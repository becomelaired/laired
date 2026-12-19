# Laired on Solana Devnet

The Laired Anchor program is deployed live on **Solana Devnet**, and a live 3-asset on-chain ETF (`LRD3`) was created, minted, and partially redeemed on-chain. Every address and signature below was checked against Solana Devnet RPC (`https://api.devnet.solana.com`) and is finalized.

- Network: Solana Devnet
- Deployed: Dec 18, 2026, 8:18 PM ET (slot `534613547`)
- Upgrade authority: `6Xt62EfTShmYDvwyVE1noaKtoG7xoMS7p49PEqtSwkkJ`
- ProgramData account: `2eb9THGEs2vCxkSaeAa7ViHLBCmm89s4Wz9UbhBqKYz4`
- On-chain binary: 303,096 bytes, SBPF v3, byte-for-byte identical to a local `cargo build-sbf --arch v3` build of this repo

> Build note: Devnet has activated SIMD-0500, which rejects deployment of SBPF v0/v1/v2 programs. Build the deployable binary with `cargo build-sbf --arch v3`. The full SBF test suite (13/13) passes against the v3 binary on `solana-test-validator`.

## Program

| Item | Address | Explorer |
| --- | --- | --- |
| Program ID | `2Njr9R9SPE3EJrVMUD8RDy23Gm3P6LBFyoCxUWRmwRSg` | [view](https://explorer.solana.com/address/2Njr9R9SPE3EJrVMUD8RDy23Gm3P6LBFyoCxUWRmwRSg?cluster=devnet) |
| ProgramData | `2eb9THGEs2vCxkSaeAa7ViHLBCmm89s4Wz9UbhBqKYz4` | [view](https://explorer.solana.com/address/2eb9THGEs2vCxkSaeAa7ViHLBCmm89s4Wz9UbhBqKYz4?cluster=devnet) |
| ProtocolConfig PDA (`["protocol"]`) | `2NU3HamL2Nw91Ynt2ggyfierQre39hiYQi4dcVDgVShf` | [view](https://explorer.solana.com/address/2NU3HamL2Nw91Ynt2ggyfierQre39hiYQi4dcVDgVShf?cluster=devnet) |
| Protocol treasury | `CoFuKZbru4TGBm19Yon3zr6Y8DDTU7gqdgP3Q9sonWmH` | [view](https://explorer.solana.com/address/CoFuKZbru4TGBm19Yon3zr6Y8DDTU7gqdgP3Q9sonWmH?cluster=devnet) |

## Demo On-Chain ETF: `LRD3` (etfId = 1)

`Laired Devnet 3-Asset ETF`, mint fee `25 bps`, finalized (basket immutable). The basket uses three SPL test tokens with 6, 8, and 9 decimals; each whole share (1,000,000 raw share units) is backed by 1 whole unit of each component.

| Item | Address | Explorer |
| --- | --- | --- |
| ETF PDA (`["etf", 1]`) | `J6BL8dX9DSGwJcLF1bZy3fxPPoByoxi9QMP8jvP9JFvu` | [view](https://explorer.solana.com/address/J6BL8dX9DSGwJcLF1bZy3fxPPoByoxi9QMP8jvP9JFvu?cluster=devnet) |
| ETF share mint (`["etf_mint", etf]`, 6 decimals) | `26h4Zc2VHfrySze8uyTaFAA42JKPj5bszZZR9BXtvKTD` | [view](https://explorer.solana.com/address/26h4Zc2VHfrySze8uyTaFAA42JKPj5bszZZR9BXtvKTD?cluster=devnet) |
| Component A mint (6 decimals, `units_per_share` 1,000,000) | `tEmYSPgSTMbqXAPr47QcauqaVgG28xws59X7dRLHhXX` | [view](https://explorer.solana.com/address/tEmYSPgSTMbqXAPr47QcauqaVgG28xws59X7dRLHhXX?cluster=devnet) |
| Component A custody vault | `Ec5icy9tna1k8ZHhyCYWt8SixcuBLeNRMDsJKZ9noNYd` | [view](https://explorer.solana.com/address/Ec5icy9tna1k8ZHhyCYWt8SixcuBLeNRMDsJKZ9noNYd?cluster=devnet) |
| Component B mint (8 decimals, `units_per_share` 100,000,000) | `C6D84YBhb4vdgBgvw9nkHmFuZ5vLhnaxtrHdfXKVn5mx` | [view](https://explorer.solana.com/address/C6D84YBhb4vdgBgvw9nkHmFuZ5vLhnaxtrHdfXKVn5mx?cluster=devnet) |
| Component B custody vault | `6ikgWwwWGG6ZXZxrFqGKeYcrKK6PJWd1isANFWKmoaLg` | [view](https://explorer.solana.com/address/6ikgWwwWGG6ZXZxrFqGKeYcrKK6PJWd1isANFWKmoaLg?cluster=devnet) |
| Component C mint (9 decimals, `units_per_share` 1,000,000,000) | `7aqnxDJDJ75AXMFnwrzirjEpgJuTj6qPSTJZGUXzqgA1` | [view](https://explorer.solana.com/address/7aqnxDJDJ75AXMFnwrzirjEpgJuTj6qPSTJZGUXzqgA1?cluster=devnet) |
| Component C custody vault | `Bduo2cYnhL8D36DcxsLa4X2M74JL5A5athqL4ZB7bdWj` | [view](https://explorer.solana.com/address/Bduo2cYnhL8D36DcxsLa4X2M74JL5A5athqL4ZB7bdWj?cluster=devnet) |

### Live state after the demo

The demo minted 10.000000 shares and then redeemed 4.000000, leaving **6.000000 live shares** (`total_shares = 6,000,000` raw, equal to the share mint supply) backed exactly 1:1:

| Vault | Balance (UI) | Required = total_shares × units_per_share | Exact |
| --- | --- | --- | --- |
| Component A | 6,000,000 | 6,000,000 | yes |
| Component B | 6,000,000 | 6,000,000 | yes |
| Component C | 6,000,000 | 6,000,000 | yes |

## Transactions (all finalized on Devnet)

| Step | Signature |
| --- | --- |
| Program deploy | [`5JURQBCCMW4RXvmzKb9Ls9RCCAmynaJetVq5WZLUg1y1v5YWUqU5UyLKLf7mpBWRYgpT2EPUBhPZ35e6vyZxA7NW`](https://explorer.solana.com/tx/5JURQBCCMW4RXvmzKb9Ls9RCCAmynaJetVq5WZLUg1y1v5YWUqU5UyLKLf7mpBWRYgpT2EPUBhPZ35e6vyZxA7NW?cluster=devnet) |
| `initialize_protocol` (event `ProtocolInitialized`) | [`2z6aiLQ39RjCRDutpWVumEEAUpHyAJpZTSwADRA2YqgXHys5z7beEFT34pHiGq8zKjiAo9xB4e1J9KnpPTshvqyJ`](https://explorer.solana.com/tx/2z6aiLQ39RjCRDutpWVumEEAUpHyAJpZTSwADRA2YqgXHys5z7beEFT34pHiGq8zKjiAo9xB4e1J9KnpPTshvqyJ?cluster=devnet) |
| Create component A test mint (6 decimals) | [`4KCGQ4BFBXNGec4EG39zJ2KAHCQXMn51zw6zMZQ39dieWL61Kb3WFq9dRqBZGSXtiWeUZCMVYty5hXYb4uFmbwPX`](https://explorer.solana.com/tx/4KCGQ4BFBXNGec4EG39zJ2KAHCQXMn51zw6zMZQ39dieWL61Kb3WFq9dRqBZGSXtiWeUZCMVYty5hXYb4uFmbwPX?cluster=devnet) |
| Create component B test mint (8 decimals) | [`4Qn1YC5rnDaBo6pJVm9R59quPXtSnKakAAkDNdNUMdg5SzxoPQ3tL6oTZfe8EwXmXhDHJ4RSoAmDr6j8TS7DbLL1`](https://explorer.solana.com/tx/4Qn1YC5rnDaBo6pJVm9R59quPXtSnKakAAkDNdNUMdg5SzxoPQ3tL6oTZfe8EwXmXhDHJ4RSoAmDr6j8TS7DbLL1?cluster=devnet) |
| Create component C test mint (9 decimals) | [`ZRQiCwKQtK2kVeVt82x4icNbpLRqQA8dKCztNVj1t8YAGBaWCQFLFdymzmam5KZT2t3P4B8yvZGuAbh6wYcfXFf`](https://explorer.solana.com/tx/ZRQiCwKQtK2kVeVt82x4icNbpLRqQA8dKCztNVj1t8YAGBaWCQFLFdymzmam5KZT2t3P4B8yvZGuAbh6wYcfXFf?cluster=devnet) |
| `create_etf` (etfId 1, `LRD3`, event `EtfCreated`) | [`35WVzdBo2StVHMGMUTFzqsZHQzsbPTrZkkhD4VsbFSnVmCs7ry2scPmyNzMosRJFBWVrZPp9pKpGwmuSzPUZHj8b`](https://explorer.solana.com/tx/35WVzdBo2StVHMGMUTFzqsZHQzsbPTrZkkhD4VsbFSnVmCs7ry2scPmyNzMosRJFBWVrZPp9pKpGwmuSzPUZHj8b?cluster=devnet) |
| `add_component` A | [`2suG1v81WteYemRrKpYKhFAdvnYJ6bx67ewmLGpa1nkUbcPfSd5aWkQnZ5JvcvYsym6yTRS8DiWsBABE1rDogwfT`](https://explorer.solana.com/tx/2suG1v81WteYemRrKpYKhFAdvnYJ6bx67ewmLGpa1nkUbcPfSd5aWkQnZ5JvcvYsym6yTRS8DiWsBABE1rDogwfT?cluster=devnet) |
| `add_component` B | [`Xy6znodJ3AE95HN7FjAiaUypawtUnSR2QvPhVB1MKSCNyRCXpN4jHBTtWbRfhYA3gCYxdPkNFaQ6Cm7wRJrjARF`](https://explorer.solana.com/tx/Xy6znodJ3AE95HN7FjAiaUypawtUnSR2QvPhVB1MKSCNyRCXpN4jHBTtWbRfhYA3gCYxdPkNFaQ6Cm7wRJrjARF?cluster=devnet) |
| `add_component` C | [`2nJuZtAp6nNdriwtaasPEGjnJti3QxGYLdXcaBtXvVj8f728zACCkUJVqQsEt6SrEwEufULKfb3eY8h7g3MBeiBR`](https://explorer.solana.com/tx/2nJuZtAp6nNdriwtaasPEGjnJti3QxGYLdXcaBtXvVj8f728zACCkUJVqQsEt6SrEwEufULKfb3eY8h7g3MBeiBR?cluster=devnet) |
| `finalize_etf` (event `EtfFinalized`, 3 components) | [`FMtcfw5eg1DVZxRqF84ghBBtNsWuijCnZE2AP957k19S1BpfckW4zkggeCX6kx1HeFFqGKqx2uKGfc7ns7btEFq`](https://explorer.solana.com/tx/FMtcfw5eg1DVZxRqF84ghBBtNsWuijCnZE2AP957k19S1BpfckW4zkggeCX6kx1HeFFqGKqx2uKGfc7ns7btEFq?cluster=devnet) |
| `update_protocol_config` (treasury set to `CoFuKZ...sonWmH`) | [`4nkCC4vr13KWQr2j9Hro4naJhadmKWPS4zj62Ks2T14rQsSkb4bZbNzwRqvPF4zvCAHaC1JpZBM6PnLrS7sJcZ4D`](https://explorer.solana.com/tx/4nkCC4vr13KWQr2j9Hro4naJhadmKWPS4zj62Ks2T14rQsSkb4bZbNzwRqvPF4zvCAHaC1JpZBM6PnLrS7sJcZ4D?cluster=devnet) |
| **Live `mint_shares`** (10.000000 shares, event `SharesMinted`) | [`54CJk3DQNz1KUbWmXypExDW4JJprs9xcj2nNfHWnLDa2xwiS7KP5JAhnNPV99keRtWVfg5jgBf8XMFuvZ3CoW9U1`](https://explorer.solana.com/tx/54CJk3DQNz1KUbWmXypExDW4JJprs9xcj2nNfHWnLDa2xwiS7KP5JAhnNPV99keRtWVfg5jgBf8XMFuvZ3CoW9U1?cluster=devnet) |
| **Live partial `redeem_shares`** (4.000000 shares, event `SharesRedeemed`) | [`3DTXAuj36oLpK7BwmFqwnr1my2P6PT4V6hbq6cNLuTHzatFu7vpVF8JcGbMKUcD3kgnG5nUAQzFAEj3cispPEqVc`](https://explorer.solana.com/tx/3DTXAuj36oLpK7BwmFqwnr1my2P6PT4V6hbq6cNLuTHzatFu7vpVF8JcGbMKUcD3kgnG5nUAQzFAEj3cispPEqVc?cluster=devnet) |

Decoded Anchor events from the Devnet logs:

- `SharesMinted`: `totalSharesMinted=10000000`, `userShares=9975000`, `feeShares=25000` (25 bps), `newTotalShares=10000000`. After mint, all three vaults held exactly `total_shares × units_per_share` (`verifyBasketBacking = true`).
- `SharesRedeemed`: `sharesBurned=4000000`, `newTotalShares=6000000`. After redeem, all three vaults again held exactly `total_shares × units_per_share` (`verifyBasketBacking = true`).

Note: the protocol was first initialized with the deployer as treasury. `mint_shares` requires the user's ETF share account and the treasury's ETF share account to be different accounts, so the treasury was moved to a separate address before minting.

## Inspect the live Devnet state

Program info:

```bash
solana program show 2Njr9R9SPE3EJrVMUD8RDy23Gm3P6LBFyoCxUWRmwRSg --url devnet
```

Raw account data via curl:

```bash
# ETF PDA (EtfBasket account)
curl -s https://api.devnet.solana.com -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"getAccountInfo","params":["J6BL8dX9DSGwJcLF1bZy3fxPPoByoxi9QMP8jvP9JFvu",{"encoding":"base64"}]}'

# Custody vault balances (returns uiAmount directly)
for v in Ec5icy9tna1k8ZHhyCYWt8SixcuBLeNRMDsJKZ9noNYd 6ikgWwwWGG6ZXZxrFqGKeYcrKK6PJWd1isANFWKmoaLg Bduo2cYnhL8D36DcxsLa4X2M74JL5A5athqL4ZB7bdWj; do
  curl -s https://api.devnet.solana.com -H 'content-type: application/json' \
    -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"getTokenAccountBalance\",\"params\":[\"$v\"]}"
done
```

Read-only SDK snippet (no wallet needed):

```ts
import { Connection } from "@solana/web3.js";
import { LairedClient, verifyBasketBacking } from "@laired/sdk";

const connection = new Connection("https://api.devnet.solana.com", "confirmed");
const client = LairedClient.readOnly(connection);

const etfs = await client.fetchAllEtfs();
for (const etf of etfs) {
  const report = await client.fetchVaultBalances(etf);
  console.log(etf.symbol, etf.name, "shares:", etf.totalShares.toString());
  for (const v of report.vaults) {
    console.log("  vault", v.vault.toBase58(), "balance", v.balance.toString(), "required", v.requiredBalance.toString());
  }
  console.log(
    "  1:1 backed:",
    verifyBasketBacking(
      report.vaults.map((v) => v.balance),
      etf.totalShares,
      etf.components.map((c) => c.unitsPerShare)
    )
  );
}
```

## Reproduce the demo

```bash
cargo build-sbf --arch v3
./scripts/deploy-devnet.sh                 # uses .keys/devnet-deployer.json (never committed)
cd sdk && npm run build && cd ..
node scripts/devnet-demo.mjs               # creates the next demo; etfId 1 already exists
```

`scripts/devnet-demo.mjs` signs only with `.keys/devnet-deployer.json`. `.keys/` and `target/` are gitignored, so no keypair is ever committed.

## Live Proof-of-Reserve CLI (`laired-verify`)

Run a zero-keypair, read-only 1:1 vault solvency audit directly against Solana Devnet:

```bash
# Human-readable terminal audit report
node sdk/dist/cli.js --rpc https://api.devnet.solana.com

# Or via npm script inside sdk/
cd sdk && npm run verify:devnet

# Machine-readable JSON output (ready for becomelaired.com api/ Proof-of-Reserve endpoints)
node sdk/dist/cli.js --rpc https://api.devnet.solana.com --json
```

Exit code is `0` if and only if every finalized on-chain ETF is 100% 1:1 backed across all component custody vaults (`balance >= total_shares * units_per_share`), and `1` if any shortfall or RPC error is detected.
