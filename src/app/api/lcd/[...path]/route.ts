import { NextResponse, type NextRequest } from "next/server";
import { DIANA_REST_API } from "@/lib/chain";

const ALLOWED_PREFIXES = [
  "qorechain/pqc/v1/kem/",
  "qorechain/pqc/v1/account/",
  "qorechain/pqc/v1/evm_window/",
  "cosmos/evm/vm/v1/params",
  "cosmos/tx/v1beta1/txs/",
  "cosmos/bank/v1beta1/balances/",
];

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;
  const joined = path.join("/");

  if (!ALLOWED_PREFIXES.some((prefix) => joined.startsWith(prefix))) {
    return NextResponse.json(
      { error: "Read-only Diana REST path not allowlisted." },
      { status: 403 }
    );
  }

  if (joined.includes("..") || joined.includes("?")) {
    return NextResponse.json({ error: "Invalid path." }, { status: 400 });
  }

  try {
    const upstream = await fetch(`${DIANA_REST_API}/${joined}`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    const text = await upstream.text();
    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch {
      payload = { raw: text };
    }
    return NextResponse.json(payload, {
      status: upstream.status,
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: "Unable to reach QoreChain Diana REST endpoint.",
        detail: err instanceof Error ? err.message : "Network error",
      },
      { status: 502 }
    );
  }
}
