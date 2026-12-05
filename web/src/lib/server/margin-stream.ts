import Client, {
  CommitmentLevel,
  SubscribeRequest,
} from "@triton-one/yellowstone-grpc";
import { deriveTraderAddresses, type Authority } from "@ellipsis-labs/rise";
import { address } from "@solana/kit";
import { PublicKey } from "@solana/web3.js";
import { watches } from "./margin-store";

export async function watchAccounts(refresh: (owner: string) => Promise<void>) {
  let stream: Awaited<ReturnType<Client["subscribe"]>> | undefined;
  let filter = "";
  const last = new Map<string, number>();
  async function sync() {
    try {
      const owners = [...new Set(watches().map((w) => w.authority))].sort();
      const key = owners.join(",");
      if (filter === key && (stream || !key)) return;
      stream?.destroy();
      stream = undefined;
      filter = "";
      if (!owners.length) return;
      const map = new Map<string, string>(
        await Promise.all(
          owners.map(
            async (owner) =>
              [
                await deriveTraderAddresses(
                  address(owner) as Authority,
                  0,
                  0,
                ).traderAccount(),
                owner,
              ] as const,
          ),
        ),
      );
      const client = new Client(
        process.env.YELLOWSTONE_GRPC_URL!,
        process.env.YELLOWSTONE_GRPC_TOKEN,
        undefined,
      );
      await client.connect();
      const current = await client.subscribe(
        SubscribeRequest.fromPartial({
          commitment: CommitmentLevel.CONFIRMED,
          accounts: {
            margin: { account: [...map.keys()], owner: [], filters: [] },
          },
        }),
      );
      filter = key;
      stream = current;
      const reset = () => {
        if (stream === current) {
          stream = undefined;
          filter = "";
        }
      };
      current.on("error", reset).on("close", reset).on("end", reset);
      current.on("data", (update) => {
        const pk = update.account?.account?.pubkey;
        const owner = pk && map.get(address(new PublicKey(pk).toBase58()));
        if (owner && Date.now() - (last.get(owner) ?? 0) > 2000) {
          last.set(owner, Date.now());
          void refresh(owner);
        }
      });
    } catch {
      filter = "";
    } finally {
      setTimeout(() => void sync(), 10000).unref();
    }
  }
  await sync();
}
