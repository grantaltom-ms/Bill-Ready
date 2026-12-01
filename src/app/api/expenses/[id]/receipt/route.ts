export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { getStore } from "@/lib/db";

export const runtime = "nodejs";

/** The receipt for one of the signed-in contractor's own costs. Never public. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const store = getStore();
  const user = await store.currentUser();
  const contractor = user ? await store.contractorForUser(user.id) : null;
  if (!contractor) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const [expense] = await store.getExpenses(contractor.id, [id]);
  if (!expense?.receipt_path) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const file = await store.readReceipt(contractor.id, expense.receipt_path);
  if (!file) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return new NextResponse(Buffer.from(file.bytes), {
    headers: {
      "content-type": file.contentType,
      "content-disposition": "inline",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
