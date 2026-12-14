import { describe, expect, it } from "vitest";
import { deflateRawSync } from "node:zlib";
import { labelFor, matchCity, parseRatesCsv, pct, pickQuarter, quarterFor, rateFileLinks, type WaRateTable } from "@/lib/tax/wa-rates";
import { unzipEntries } from "@/lib/tax/unzip";

// Same shape as DOR's real Rates_27Q1.csv (header names for the dates vary by quarter).
const CSV = [
  "﻿Name,Code,State,Local,RTA,Rate,Effective Date,Expiration Date",
  "ADAMS COUNTY,0100,0.065,0.015,0,0.08,20270101,20270331",
  "OTHELLO,0103,0.065,0.017,0,0.082,20270101,20270331",
  "KING COUNTY,1700,0.065,0.036,0,0.101,20270101,20270331",
  "BOTHELL,1703,0.065,0.039,0,0.104,20270101,20270331",
  "RENTON,1725,0.065,0.037,0,0.102,20270101,20270331",
  "SEATTLE,1726,0.065,0.0385,0,0.1035,20270101,20270331",
  "BOTHELL,3115,0.065,0.041,0,0.106,20270101,20270331",
  "",
].join("\r\n");

const table = (): WaRateTable => parseRatesCsv(CSV, "2027Q1");

describe("WA DOR rate table", () => {
  it("reads every row with its code, rate and dates", () => {
    const t = table();
    expect(t.quarter).toBe("2027Q1");
    expect(t.locations).toHaveLength(7);
    const seattle = t.locations.find((l) => l.code === "1726")!;
    expect(seattle).toMatchObject({ name: "SEATTLE", label: "Seattle", rate: 0.1035 });
    expect(t.effective).toBe("2027-01-01");
    expect(t.expires).toBe("2027-03-31");
  });

  it("names county rows as their unincorporated area and keeps same-named places apart", () => {
    expect(labelFor("KING COUNTY")).toBe("Unincorporated King County");
    expect(labelFor("SEDRO-WOOLLEY")).toBe("Sedro-Woolley");
    const bothells = table().locations.filter((l) => l.name === "BOTHELL").map((l) => l.label);
    expect(bothells).toEqual(["Bothell (location 1703)", "Bothell (location 3115)"]);
  });

  it("refuses a file that isn't the rate table", () => {
    expect(() => parseRatesCsv("a,b,c\n1,2,3", "2027Q1")).toThrow();
    expect(() => parseRatesCsv(CSV.replace("0.1035", "1.35"), "2027Q1")).toThrow();
  });

  it("finds the quarter for an invoice date", () => {
    expect(quarterFor("2026-12-14")).toBe("2026Q4");
    expect(quarterFor("2027-01-01")).toBe("2027Q1");
    expect(quarterFor("2027-06-30")).toBe("2027Q2");
  });

  it("uses that quarter's file, else the latest earlier one", () => {
    const have = ["2026Q3", "2026Q4", "2027Q1"];
    expect(pickQuarter("2026Q4", have)).toBe("2026Q4");
    expect(pickQuarter("2027Q3", have)).toBe("2027Q1");
    expect(pickQuarter("2025Q1", have)).toBe("2026Q3");
    expect(pickQuarter("2027Q1", [])).toBeNull();
  });

  it("finds the rate file links on DOR's page", () => {
    const html = `<a href="/sites/default/files/2026-11/Rates_27Q1.zip">Q1</a>
      <a href="https://dor.wa.gov/sites/default/files/2026-08/Rates_26Q4.zip">Q4</a>
      <a href="/sites/default/files/2026-11/Something_else.zip">x</a>`;
    const links = rateFileLinks(html);
    expect(links.get("2027Q1")).toBe("https://dor.wa.gov/sites/default/files/2026-11/Rates_27Q1.zip");
    expect(links.get("2026Q4")).toBe("https://dor.wa.gov/sites/default/files/2026-08/Rates_26Q4.zip");
    expect(links.size).toBe(2);
  });

  it("matches what a contractor types", () => {
    const t = table();
    const found = (q: string) => {
      const m = matchCity(t, q);
      return m.kind === "found" ? m.location.code : m.kind;
    };
    expect(found("Renton")).toBe("1725");
    expect(found("  renton, wa ")).toBe("1725");
    expect(found("SEATTLE, Washington")).toBe("1726");
    expect(found("King County")).toBe("1700");
    expect(found("Unincorporated King County")).toBe("1700");
    expect(found("Bothell (location 3115)")).toBe("3115");
    expect(found("Bothell")).toBe("pick");
    expect(found("Portland")).toBe("none");
    expect(found("")).toBe("none");
    const m = matchCity(t, "Rent");
    expect(m.kind === "none" && m.suggestions.map((s) => s.code)).toEqual(["1725"]);
  });

  it("shows rates as people write them", () => {
    expect(pct(0.1035)).toBe("10.35%");
    expect(pct(0.102)).toBe("10.2%");
    expect(pct(0.08)).toBe("8%");
  });
});

/** Build a ZIP the way DOR's server does (one deflated file), to test the reader without the network. */
function zipOf(name: string, text: string, method: 0 | 8 = 8): Uint8Array {
  const raw = Buffer.from(text);
  const body = method === 8 ? deflateRawSync(raw) : raw;
  const nameB = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(method, 8);
  local.writeUInt32LE(body.length, 18);
  local.writeUInt32LE(raw.length, 22);
  local.writeUInt16LE(nameB.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(method, 10);
  central.writeUInt32LE(body.length, 20);
  central.writeUInt32LE(raw.length, 24);
  central.writeUInt16LE(nameB.length, 28);
  central.writeUInt32LE(0, 42);
  const cdOffset = local.length + nameB.length + body.length;
  const cdSize = central.length + nameB.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(cdSize, 12);
  end.writeUInt32LE(cdOffset, 16);
  return new Uint8Array(Buffer.concat([local, nameB, body, central, nameB, end]));
}

describe("rate file unzip", () => {
  it("reads a deflated CSV out of the ZIP", () => {
    const [entry] = unzipEntries(zipOf("Rates_27Q1.csv", CSV));
    expect(entry.name).toBe("Rates_27Q1.csv");
    expect(parseRatesCsv(new TextDecoder().decode(entry.data), "2027Q1").locations).toHaveLength(7);
  });

  it("reads a stored (uncompressed) entry too", () => {
    const [entry] = unzipEntries(zipOf("a.csv", "hello", 0));
    expect(new TextDecoder().decode(entry.data)).toBe("hello");
  });

  it("refuses something that isn't a ZIP", () => {
    expect(() => unzipEntries(new Uint8Array([1, 2, 3, 4]))).toThrow();
  });
});
