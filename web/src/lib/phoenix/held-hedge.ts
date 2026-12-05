import { Connection, PublicKey } from "@solana/web3.js";
import { CARRY_ASSETS, type CarryShort } from "./carry";
import type { MarketInfo } from "./markets";
import { buildTx, DEFAULT_SLIPPAGE, floorTo, marketOrderIx } from "./pair";

export const JITOSOL = CARRY_ASSETS[0];
const stakePool = new PublicKey("Jito4APyf642JPZPx3hGc6WWJ8zPKtRbRs4P815Awbb");
const stakePoolProgram = new PublicKey(
  "SPoo1Ku8WFXoNDMHPsrGSTSG1Y47rzgn41SLUNakuHy",
);
const jitoMint = new PublicKey(JITOSOL.spotMint);
const tokenScale = BigInt(1e9);

export async function jitoSolRate(connection: Connection) {
  const pool = await connection.getAccountInfo(stakePool, "confirmed");
  // SPL StakePool Borsh layout: pool mint at 162, then fee and token-program
  // addresses, then total lamports and pool token supply as little-endian u64s.
  if (
    !pool?.owner.equals(stakePoolProgram) ||
    pool.data.length < 274 ||
    pool.data[0] !== 1 ||
    !new PublicKey(pool.data.subarray(162, 194)).equals(jitoMint)
  ) {
    throw new Error("Could not verify the JitoSOL stake pool.");
  }
  const { buffer, byteOffset, byteLength } = pool.data;
  const data = new DataView(buffer, byteOffset, byteLength);
  const lamports = Number(data.getBigUint64(258, true));
  const supply = Number(data.getBigUint64(266, true));
  if (lamports <= 0 || supply <= 0)
    throw new Error("JitoSOL exchange rate unavailable.");
  return lamports / supply;
}

export function jitoAmount(text: string) {
  if (!/^\d*\.?\d{0,9}$/.test(text)) return BigInt(0);
  const [whole, fraction = ""] = text.split(".");
  return BigInt(whole || "0") * tokenScale + BigInt(fraction.padEnd(9, "0"));
}

export function jitoAmountText(raw: bigint) {
  const fraction = String(raw % tokenScale)
    .padStart(9, "0")
    .replace(/0+$/, "");
  return String(raw / tokenScale) + (fraction ? "." + fraction : "");
}

export function hedgeSize(raw: bigint, rate: number, decimals: number) {
  return floorTo((Number(raw) / Number(tokenScale)) * rate, decimals);
}

export async function planHeldHedge(
  connection: Connection,
  authority: PublicKey,
  market: MarketInfo | undefined,
  mark: number,
  units: number,
  close: boolean,
) {
  if (market?.status !== "active" || !Number.isFinite(mark) || mark <= 0)
    throw new Error("The Phoenix SOL market is unavailable.");
  if (!Number.isFinite(units) || units <= 0)
    throw new Error("The amount must cover at least one Phoenix lot.");
  const limitPrice =
    mark * (1 + (close ? DEFAULT_SLIPPAGE : -DEFAULT_SLIPPAGE));
  const notional = units * mark;
  const short: CarryShort = {
    symbol: JITOSOL.perp,
    units,
    mark,
    limitPrice,
    notional,
    feeUsd: units * limitPrice * market.takerFee,
  };
  const ix = await marketOrderIx(
    authority.toBase58(),
    short.symbol,
    close,
    units,
    market.baseLotsDecimals,
    limitPrice,
    close,
  );
  return {
    ...(await buildTx(connection, authority, [ix])),
    short,
    close,
  };
}

export type HeldHedgePlan = Awaited<ReturnType<typeof planHeldHedge>>;
