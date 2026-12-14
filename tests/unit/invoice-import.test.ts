import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SAMPLE_PAST_INVOICES,
  pastInvoiceRequestBody,
  sampleFor,
  toPastInvoiceReading,
  type FoundCustomerFields,
  type PastInvoiceReading,
} from "@/lib/invoice-import/reader";
import { mergeCustomers, normName, pickBusiness, rowToCustomer, sameCustomer } from "@/lib/invoice-import/merge";

const biz = { name: "Cascade Tile & Stone LLC", email: "office@cascadetile.example", phone: "(206) 555-0177", address: "4410 Rainier Ave S" };
const blank: FoundCustomerFields = { name: "", company: "", email: "", phone: "", billing_address: "", service_address: "" };
const reading = (customers: Partial<FoundCustomerFields>[], business = biz): PastInvoiceReading => ({
  business,
  customers: customers.map((c) => ({ ...blank, ...c })),
  sample: false,
});

describe("toPastInvoiceReading", () => {
  it("keeps contact details, drops nameless customers and bad emails", () => {
    const r = toPastInvoiceReading(
      {
        business: { name: "  Cascade   Tile ", email: "Office@CascadeTile.example", phone: "206 555 0177", address: "" },
        customers: [
          { name: "Maria Garcia", company: "", email: "MARIA@EXAMPLE.COM", phone: "", billing_address: "812 18th Ave", service_address: "" },
          { name: "", company: "", email: "x@example.com", phone: "", billing_address: "", service_address: "" },
          { name: "No Email", company: "", email: "not an email", phone: "", billing_address: "", service_address: "" },
          "garbage",
        ],
      },
      false,
    );
    expect(r.business).toEqual({ name: "Cascade Tile", email: "office@cascadetile.example", phone: "206 555 0177", address: "" });
    expect(r.customers.map((c) => c.name)).toEqual(["Maria Garcia", "No Email"]);
    expect(r.customers[0].email).toBe("maria@example.com");
    expect(r.customers[1].email).toBe("");
  });

  it("survives a reply with nothing useful in it", () => {
    expect(toPastInvoiceReading(null, false)).toEqual({ business: { name: "", email: "", phone: "", address: "" }, customers: [], sample: false });
    expect(toPastInvoiceReading({ business: 5, customers: "x" }, false).customers).toEqual([]);
  });

  it("cuts overlong fields instead of failing", () => {
    const r = toPastInvoiceReading({ business: { name: "A".repeat(500), email: "", phone: "", address: "" }, customers: [] }, false);
    expect(r.business.name).toHaveLength(120);
  });
});

describe("sampleFor", () => {
  it("picks the sample by file name, longest key first", () => {
    expect(sampleFor("garcia.pdf").customers[0].email).toBe("maria.garcia@example.com");
    expect(sampleFor("Garcia-Again.jpg").customers[0].service_address).toContain("2207 E Union");
    expect(sampleFor("nguyen-statement.pdf").customers).toHaveLength(2);
    expect(sampleFor("whatever.pdf").sample).toBe(true);
  });
});

describe("sameCustomer", () => {
  it("matches on email, and never across two different emails", () => {
    expect(sameCustomer({ display_name: "M Garcia", email: "m@x.com" }, { display_name: "Maria", email: "M@X.com" })).toBe(true);
    expect(sameCustomer({ display_name: "Maria Garcia", email: "a@x.com" }, { display_name: "Maria Garcia", email: "b@x.com" })).toBe(false);
  });
  it("matches on name or phone when an email is missing", () => {
    expect(sameCustomer({ display_name: "Maria  Garcia." }, { display_name: "maria garcia", email: "m@x.com" })).toBe(true);
    expect(sameCustomer({ display_name: "A", phone: "+1 (206) 555-0121" }, { display_name: "B", phone: "206.555.0121" })).toBe(true);
    expect(sameCustomer({ display_name: "Brightwater PM LLC" }, { display_name: "Dana", company: "Brightwater PM" })).toBe(true);
    expect(sameCustomer({ display_name: "Tom Nguyen" }, { display_name: "Maria Garcia" })).toBe(false);
  });
  it("ignores names too short to mean anything", () => {
    expect(normName("Co.")).toBe("");
    expect(sameCustomer({ display_name: "Jo" }, { display_name: "Jo" })).toBe(false);
  });
});

describe("mergeCustomers", () => {
  it("folds repeats across invoices, fills blanks, counts invoices", () => {
    const rows = mergeCustomers(
      [],
      [
        reading([{ name: "Maria Garcia", email: "maria@example.com" }]),
        reading([{ name: "Maria Garcia", phone: "206-555-0121", service_address: "2207 E Union St" }]),
        reading([{ name: "Tom Nguyen" }, { name: "maria garcia", email: "maria@example.com" }]),
      ],
      [],
    );
    expect(rows.map((r) => [r.name, r.invoices, r.keep])).toEqual([
      ["Maria Garcia", 3, true],
      ["Tom Nguyen", 1, true],
    ]);
    expect(rows[0].phone).toBe("206-555-0121");
    expect(rows[0].service_address).toBe("2207 E Union St");
  });

  it("never overwrites what the contractor edited, and leaves the old rows alone", () => {
    const first = mergeCustomers([], [reading([{ name: "Maria Garcia", email: "maria@example.com", phone: "111" }])], []);
    first[0].phone = "206-555-9999";
    const second = mergeCustomers(first, [reading([{ name: "Maria Garcia", email: "maria@example.com", phone: "206-555-0000" }])], []);
    expect(second[0].phone).toBe("206-555-9999");
    expect(second[0].invoices).toBe(2);
    expect(first[0].invoices).toBe(1);
  });

  it("marks people already saved and leaves them unticked", () => {
    const rows = mergeCustomers(
      [],
      [reading([{ name: "Maria Garcia", email: "maria@example.com" }, { name: "Tom Nguyen" }])],
      [{ display_name: "Maria G.", email: "Maria@example.com" }],
    );
    expect(rows[0]).toMatchObject({ keep: false, existing_name: "Maria G." });
    expect(rows[1]).toMatchObject({ keep: true, existing_name: null });
  });

  it("drops the contractor's own business if it was read as a customer", () => {
    const rows = mergeCustomers([], [reading([{ company: "Cascade Tile and Stone" }, { name: "Someone", email: biz.email }, { name: "Real Customer" }])], []);
    expect(rows.map((r) => r.name || r.company)).toEqual(["Real Customer"]);
  });

  it("gives the same answer however many times the same invoices are added", () => {
    let rows = mergeCustomers([], Object.values(SAMPLE_PAST_INVOICES).map((s) => toPastInvoiceReading(s, true)), []);
    const names = rows.map((r) => r.name);
    for (let i = 0; i < 5; i++) rows = mergeCustomers(rows, [sampleFor("garcia.pdf"), sampleFor("brightwater.pdf")], []);
    expect(rows.map((r) => r.name)).toEqual(names);
    expect(names).toEqual(["Maria Garcia", "Dana Okafor", "Tom Nguyen"]);
  });
});

describe("pickBusiness", () => {
  it("takes each field as most invoices show it", () => {
    const b = pickBusiness([
      reading([], { ...biz, phone: "206-555-0000" }),
      reading([], { ...biz, address: "" }),
      reading([], { ...biz, name: "CASCADE TILE & STONE LLC" }),
    ]);
    expect(b).toEqual({ ...biz, phone: biz.phone });
  });
  it("is blank with nothing read", () => {
    expect(pickBusiness([])).toEqual({ name: "", email: "", phone: "", address: "" });
  });
});

describe("rowToCustomer", () => {
  it("uses the person as the name and keeps the company separately", () => {
    const base = { ...blank, keep: true, invoices: 1, existing_name: null };
    expect(rowToCustomer({ ...base, name: "Dana", company: "Brightwater" })).toMatchObject({ display_name: "Dana", company: "Brightwater" });
    expect(rowToCustomer({ ...base, company: "Brightwater" })).toMatchObject({ display_name: "Brightwater", company: "" });
  });
});

describe("pastInvoiceRequestBody", () => {
  it("sends PDFs as documents and photos as images, without forcing the tool", () => {
    const pdf = pastInvoiceRequestBody({ bytes: new Uint8Array([1]), contentType: "application/pdf" });
    expect(pdf.messages[0].content[0]).toMatchObject({ type: "document" });
    expect(pdf.tool_choice).toEqual({ type: "auto" });
    expect(pdf.tools[0].strict).toBe(true);
    const img = pastInvoiceRequestBody({ bytes: new Uint8Array([1]), contentType: "image/png" });
    expect(img.messages[0].content[0]).toMatchObject({ type: "image", source: { media_type: "image/png" } });
  });
});

describe("readPastInvoiceFile outside test mode", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  async function liveReader() {
    vi.resetModules();
    vi.stubEnv("BILLREADY_TEST_MODE", "0");
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
    return import("@/lib/invoice-import/reader");
  }

  it("reads the tool call from Claude's reply (fetch mocked)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          content: [
            { type: "text", text: "ok" },
            { type: "tool_use", input: { business: biz, customers: [{ ...blank, name: "Pat Lee", email: "pat@example.com" }] } },
          ],
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { readPastInvoiceFile } = await liveReader();
    const r = await readPastInvoiceFile({ bytes: new Uint8Array([1, 2]), contentType: "application/pdf", name: "garcia.pdf" });
    expect(r.sample).toBe(false);
    expect(r.customers[0].name).toBe("Pat Lee");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].headers["x-api-key"]).toBe("test-key");
  });

  it("fails with only a status code, never the invoice's contents", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("Maria Garcia 812 18th Ave", { status: 529 })));
    const { readPastInvoiceFile } = await liveReader();
    await expect(readPastInvoiceFile({ bytes: new Uint8Array([1]), contentType: "image/png", name: "a.png" })).rejects.toThrow(
      "invoice reading failed (529)",
    );
  });
});
