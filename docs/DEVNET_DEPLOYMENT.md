# Laired on Solana Devnet

The Laired Anchor program is deployed live on **Solana Devnet**, upgraded with **Token-2022 support + strict extension safety checks**, and backed by two live on-chain ETFs:
- **`LRD3`** (ETF #1): classic 3-asset SPL Token basket (`J6BL8dX9DSGwJcLF1bZy3fxPPoByoxi9QMP8jvP9JFvu`)
- **`LRD22`** (ETF #2): mixed **classic SPL Token + Token-2022 (`MetadataPointer` + `TokenMetadata`)** basket (`61DHT3fif1ymViXhUBe6A6bMGWaokaRz6GQrySvD7dwc`)

Every address and signature below was verified against Solana Devnet RPC (`https://api.devnet.solana.com`) and is finalized.

- Network: Solana Devnet
- Initial deploy: Dec 18, 2026, 8:18 PM ET (slot `534613547`)
- **Token-2022 upgrade**: Dec 19, 2026, 2:48 AM ET (slot `534711143`)
- Upgrade signature: [`5tY8eLAKA62MzMcaw7xvrx7hHMKx6sEbkb6TEWDVaAhsaQ1raDJ4uPsJn8gjTGMijpRDRLE7WMMdebtRztDs8gMC`](https://explorer.solana.com/tx/5tY8eLAKA62MzMcaw7xvrx7hHMKx6sEbkb6TEWDVaAhsaQ1raDJ4uPsJn8gjTGMijpRDRLE7WMMdebtRztDs8gMC?cluster=devnet)
- Upgrade authority: `6Xt62EfTShmYDvwyVE1noaKtoG7xoMS7p49PEqtSwkkJ`
- ProgramData account: `2eb9THGEs2vCxkSaeAa7ViHLBCmm89s4Wz9UbhBqKYz4`
- On-chain binary: `328,968` bytes, SBPF v3 (`cargo build-sbf --arch v3`)
- Binary SHA-256: `06ab1a08aee387a0143e8f0830340a27c7050f47ad40f8f0be2b13674817310d`

> Build note: Devnet has activated SIMD-0500, which rejects deployment of SBPF v0/v1/v2 programs. Build the deployable binary with `cargo build-sbf --arch v3`. The full SBF test suite (15/15) passes against the v3 binary on `solana-test-validator`.

## Program

| Item | Address | Explorer |
| --- | --- | --- |
| Program ID | `2Njr9R9SPE3EJrVMUD8RDy23Gm3P6LBFyoCxUWRmwRSg` | [view](https://explorer.solana.com/address/2Njr9R9SPE3EJrVMUD8RDy23Gm3P6LBFyoCxUWRmwRSg?cluster=devnet) |
| ProgramData | `2eb9THGEs2vCxkSaeAa7ViHLBCmm89s4Wz9UbhBqKYz4` | [view](https://explorer.solana.com/address/2eb9THGEs2vCxkSaeAa7ViHLBCmm89s4Wz9UbhBqKYz4?cluster=devnet) |
| ProtocolConfig PDA (`["protocol"]`) | `2NU3HamL2Nw91Ynt2ggyfierQre39hiYQi4dcVDgVShf` | [view](https://explorer.solana.com/address/2NU3HamL2Nw91Ynt2ggyfierQre39hiYQi4dcVDgVShf?cluster=devnet) |
| Protocol treasury | `CoFuKZbru4TGBm19Yon3zr6Y8DDTU7gqdgP3Q9sonWmH` | [view](https://explorer.solana.com/address/CoFuKZbru4TGBm19Yon3zr6Y8DDTU7gqdgP3Q9sonWmH?cluster=devnet) |

## Demo On-Chain ETF #1: `LRD3` (etfId = 1)

`Laired Devnet 3-Asset ETF`, mint fee `25 bps`, finalized (basket immutable). The basket uses three classic SPL Token test mints with 6, 8, and 9 decimals.

| Item | Address | Explorer |
| --- | --- | --- |
| ETF PDA (`["etf", 1]`) | `J6BL8dX9DSGwJcLF1bZy3fxPPoByoxi9QMP8jvP9JFvu` | [view](https://explorer.solana.com/address/J6BL8dX9DSGwJcLF1bZy3fxPPoByoxi9QMP8jvP9JFvu?cluster=devnet) |
| ETF share mint (`["etf_mint", etf]`, 6 decimals) | `26h4Zc2VHfrySze8uyTaFAA42JKPj5bszZZR9BXtvKTD` | [view](https://explorer.solana.com/address/26h4Zc2VHfrySze8uyTaFAA42JKPj5bszZZR9BXtvKTD?cluster=devnet) |
| Component A mint [SPL] (6 decimals, `units_per_share` 1,000,000) | `tEmYSPgSTMbqXAPr47QcauqaVgG28xws59X7dRLHhXX` | [view](https://explorer.solana.com/address/tEmYSPgSTMbqXAPr47QcauqaVgG28xws59X7dRLHhXX?cluster=devnet) |
| Component A custody vault | `Ec5icy9tna1k8ZHhyCYWt8SixcuBLeNRMDsJKZ9noNYd` | [view](https://explorer.solana.com/address/Ec5icy9tna1k8ZHhyCYWt8SixcuBLeNRMDsJKZ9noNYd?cluster=devnet) |
| Component B mint [SPL] (8 decimals, `units_per_share` 100,000,000) | `C6D84YBhb4vdgBgvw9nkHmFuZ5vLhnaxtrHdfXKVn5mx` | [view](https://explorer.solana.com/address/C6D84YBhb4vdgBgvw9nkHmFuZ5vLhnaxtrHdfXKVn5mx?cluster=devnet) |
| Component B custody vault | `6ikgWwwWGG6ZXZxrFqGKeYcrKK6PJWd1isANFWKmoaLg` | [view](https://explorer.solana.com/address/6ikgWwwWGG6ZXZxrFqGKeYcrKK6PJWd1isANFWKmoaLg?cluster=devnet) |
| Component C mint [SPL] (9 decimals, `units_per_share` 1,000,000,000) | `7aqnxDJDJ75AXMFnwrzirjEpgJuTj6qPSTJZGUXzqgA1` | [view](https://explorer.solana.com/address/7aqnxDJDJ75AXMFnwrzirjEpgJuTj6qPSTJZGUXzqgA1?cluster=devnet) |
| Component C custody vault | `Bduo2cYnhL8D36DcxsLa4X2M74JL5A5athqL4ZB7bdWj` | [view](https://explorer.solana.com/address/Bduo2cYnhL8D36DcxsLa4X2M74JL5A5athqL4ZB7bdWj?cluster=devnet) |

### `LRD3` live state

Minted `10.000000` shares and redeemed `4.000000`, leaving **`6.000000` live shares** (`total_shares = 6,000,000` raw, equal to share mint supply) backed 100% 1:1 EXACT after the Token-2022 program upgrade:

| Vault | Standard | Balance (UI) | Required = total_shares × units_per_share | Exact |
| --- | --- | --- | --- | --- |
| Component A | SPL | 6,000,000 | 6,000,000 | yes |
| Component B | SPL | 6,000,000 | 6,000,000 | yes |
| Component C | SPL | 6,000,000 | 6,000,000 | yes |

## Demo On-Chain ETF #2: `LRD22` (etfId = 2) — Mixed SPL + Token-2022

`Laired Devnet Mixed SPL + Token-2022 ETF`, mint fee `25 bps`, finalized (basket immutable). Demonstrates mixed custody across a classic SPL Token component and a Token-2022 component carrying benign `MetadataPointer` + on-chain `TokenMetadata` extensions.

| Item | Address | Explorer |
| --- | --- | --- |
| ETF PDA (`["etf", 2]`) | `61DHT3fif1ymViXhUBe6A6bMGWaokaRz6GQrySvD7dwc` | [view](https://explorer.solana.com/address/61DHT3fif1ymViXhUBe6A6bMGWaokaRz6GQrySvD7dwc?cluster=devnet) |
| ETF share mint (`["etf_mint", etf]`, 6 decimals) | `CuHTiQZrYTrZZ9n38UELDkc5JrgPZ7HpMafScvh6oUEo` | [view](https://explorer.solana.com/address/CuHTiQZrYTrZZ9n38UELDkc5JrgPZ7HpMafScvh6oUEo?cluster=devnet) |
| Component 1 mint [SPL] (6 decimals, `units_per_share` 1,000,000) | `4FDuG7zEuNCCKtGxYmUXTkhXhuJv4LwdTjqbSoY4NCHN` | [view](https://explorer.solana.com/address/4FDuG7zEuNCCKtGxYmUXTkhXhuJv4LwdTjqbSoY4NCHN?cluster=devnet) |
| Component 1 custody vault [SPL] | `AJj9VzwYsNaiHEdQW6toSTu6LYh5vmdQs7HyeUanB3j5` | [view](https://explorer.solana.com/address/AJj9VzwYsNaiHEdQW6toSTu6LYh5vmdQs7HyeUanB3j5?cluster=devnet) |
| Component 2 mint [Token-2022: `MetadataPointer` + `TokenMetadata`] (8 decimals, `units_per_share` 100,000,000) | `BHWMwEwuKJtN2mtj5fhCnoj5u1tgK6L2u749LzC5LNXx` | [view](https://explorer.solana.com/address/BHWMwEwuKJtN2mtj5fhCnoj5u1tgK6L2u749LzC5LNXx?cluster=devnet) |
| Component 2 custody vault [Token-2022] | `5jGfVLpp1ap9AV839WAspdXmYmciUaewvVb6mXmmQqBb` | [view](https://explorer.solana.com/address/5jGfVLpp1ap9AV839WAspdXmYmciUaewvVb6mXmmQqBb?cluster=devnet) |

### `LRD22` live state

Minted `10.000000` shares (`9,975,000` user + `25,000` treasury fee) and partially redeemed `3.000000` shares, leaving **`7.000000` live circulating shares** (`total_shares = 7,000,000` raw, equal to share mint supply) backed 100% 1:1 EXACT across both SPL and Token-2022 custody vaults:

| Vault | Standard | Balance (UI) | Required = total_shares × units_per_share | Exact |
| --- | --- | --- | --- | --- |
| Component 1 | SPL | 7,000,000 | 7,000,000 | yes |
| Component 2 | Token-2022 | 7,000,000 | 7,000,000 | yes |

## Transactions (all finalized on Devnet)

### Upgrade & `LRD22` (Mixed SPL + Token-2022)

| Step | Signature |
| --- | --- |
| **Program upgrade (Token-2022 v3 binary, slot `534711143`)** | [`5tY8eLAKA62MzMcaw7xvrx7hHMKx6sEbkb6TEWDVaAhsaQ1raDJ4uPsJn8gjTGMijpRDRLE7WMMdebtRztDs8gMC`](https://explorer.solana.com/tx/5tY8eLAKA62MzMcaw7xvrx7hHMKx6sEbkb6TEWDVaAhsaQ1raDJ4uPsJn8gjTGMijpRDRLE7WMMdebtRztDs8gMC?cluster=devnet) |
| Create Token-2022 component mint (`MetadataPointer` + `TokenMetadata`) | [`4mz1Pode6escwdfZUFwquADixM28y9qVRUbVH9ikeyg1DPwYvx2gEewa9ZwXAYowS8uLHt5QdTAGYb6bv5bobH9G`](https://explorer.solana.com/tx/4mz1Pode6escwdfZUFwquADixM28y9qVRUbVH9ikeyg1DPwYvx2gEewa9ZwXAYowS8uLHt5QdTAGYb6bv5bobH9G?cluster=devnet) |
| `create_etf` (etfId 2, `LRD22`) + `add_component` (SPL) | [`51kh2cozXGGj1BZHPZdjGYUdhKqWVTGS1oEsNZewcynd6P6eE7oQSEVYnDmMKCda9TgXxatjb3jaRm9D1HGTet5t`](https://explorer.solana.com/tx/51kh2cozXGGj1BZHPZdjGYUdhKqWVTGS1oEsNZewcynd6P6eE7oQSEVYnDmMKCda9TgXxatjb3jaRm9D1HGTet5t?cluster=devnet) |
| `add_component` (Token-2022) + `finalize_etf` | [`GXp8mUen16wehGdCShQs6nRWA38DRwtw9dR7Da8D6PeiBwxmKqUz5aYP3NGVrjYWYGwgo93bhRuUMBYmFgH2RMN`](https://explorer.solana.com/tx/GXp8mUen16wehGdCShQs6nRWA38DRwtw9dR7Da8D6PeiBwxmKqUz5aYP3NGVrjYWYGwgo93bhRuUMBYmFgH2RMN?cluster=devnet) |
| **Live `mint_shares`** (10.000000 `LRD22` shares) | [`5Z7jbENTebTvh3iybkmLmLhLhDLuWmaerfC47CMCSkh5TH1rhT3B6nuuCFzMFxEoczpJnQCzoc7uAzJViorUWTxG`](https://explorer.solana.com/tx/5Z7jbENTebTvh3iybkmLmLhLhDLuWmaerfC47CMCSkh5TH1rhT3B6nuuCFzMFxEoczpJnQCzoc7uAzJViorUWTxG?cluster=devnet) |
| **Live partial `redeem_shares`** (3.000000 `LRD22` shares) | [`3XFMqngTV2a7BYJqLUwafaJBfkyMWTERdioHzq2BkUbJQwXvb12hzxwTHSqFzhEaKizU5Cum3N7HtNDLt3C8qa81`](https://explorer.solana.com/tx/3XFMqngTV2a7BYJqLUwafaJBfkyMWTERdioHzq2BkUbJQwXvb12hzxwTHSqFzhEaKizU5Cum3N7HtNDLt3C8qa81?cluster=devnet) |

### Initial Deploy & `LRD3` (Classic SPL)

| Step | Signature |
| --- | --- |
| Initial program deploy (slot `534613547`) | [`5JURQBCCMW4RXvmzKb9Ls9RCCAmynaJetVq5WZLUg1y1v5YWUqU5UyLKLf7mpBWRYgpT2EPUBhPZ35e6vyZxA7NW`](https://explorer.solana.com/tx/5JURQBCCMW4RXvmzKb9Ls9RCCAmynaJetVq5WZLUg1y1v5YWUqU5UyLKLf7mpBWRYgpT2EPUBhPZ35e6vyZxA7NW?cluster=devnet) |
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
| **Live `mint_shares`** (10.000000 `LRD3` shares) | [`54CJk3DQNz1KUbWmXypExDW4JJprs9xcj2nNfHWnLDa2xwiS7KP5JAhnNPV99keRtWVfg5jgBf8XMFuvZ3CoW9U1`](https://explorer.solana.com/tx/54CJk3DQNz1KUbWmXypExDW4JJprs9xcj2nNfHWnLDa2xwiS7KP5JAhnNPV99keRtWVfg5jgBf8XMFuvZ3CoW9U1?cluster=devnet) |
| **Live partial `redeem_shares`** (4.000000 `LRD3` shares) | [`3DTXAuj36oLpK7BwmFqwnr1my2P6PT4V6hbq6cNLuTHzatFu7vpVF8JcGbMKUcD3kgnG5nUAQzFAEj3cispPEqVc`](https://explorer.solana.com/tx/3DTXAuj36oLpK7BwmFqwnr1my2P6PT4V6hbq6cNLuTHzatFu7vpVF8JcGbMKUcD3kgnG5nUAQzFAEj3cispPEqVc?cluster=devnet) |

## Live Proof-of-Reserve Audit Output (`laired-verify`)

Verified live at slot `534711408` after upgrading to the Token-2022 program and deploying `LRD22`:

```text
==============================================================================
 LAIRED PROTOCOL — LIVE PROOF-OF-RESERVE AUDIT (READ-ONLY)
==============================================================================
 Timestamp : 2026-12-19T07:49:08.083Z
 RPC       : https://api.devnet.solana.com
 Slot      : 534711408
 Program   : 2Njr9R9SPE3EJrVMUD8RDy23Gm3P6LBFyoCxUWRmwRSg
------------------------------------------------------------------------------
 PROTOCOL CONFIG
   Config PDA         : 2NU3HamL2Nw91Ynt2ggyfierQre39hiYQi4dcVDgVShf
   Authority          : 6Xt62EfTShmYDvwyVE1noaKtoG7xoMS7p49PEqtSwkkJ
   Treasury           : CoFuKZbru4TGBm19Yon3zr6Y8DDTU7gqdgP3Q9sonWmH
   Max Mint Fee       : 100 bps (1.00%)
   Global Mint Paused : NO
   Registered ETFs    : 2
------------------------------------------------------------------------------
 ON-CHAIN ETFs DISCOVERED: 2

 ETF #1 — LRD3 (Laired Devnet 3-Asset ETF)  [PASS] 100% 1:1 BACKED (EXACT)
   ETF PDA      : J6BL8dX9DSGwJcLF1bZy3fxPPoByoxi9QMP8jvP9JFvu
   Share Mint   : 26h4Zc2VHfrySze8uyTaFAA42JKPj5bszZZR9BXtvKTD
   Live Shares  : 6.000000 (6000000 raw)
   Mint Fee     : 25 bps | Finalized: true | Mint Paused: false
   Custody Vaults (3):
     [1] Mint  : tEmYSPgSTMbqXAPr47QcauqaVgG28xws59X7dRLHhXX [SPL] (decimals=6, units/share=1000000)
         Vault : Ec5icy9tna1k8ZHhyCYWt8SixcuBLeNRMDsJKZ9noNYd
         Bal   : 6000000 (6000000000000 raw) / Required: 6000000 (6000000000000 raw) -> EXACT 1:1 (100.00%)
     [2] Mint  : C6D84YBhb4vdgBgvw9nkHmFuZ5vLhnaxtrHdfXKVn5mx [SPL] (decimals=8, units/share=100000000)
         Vault : 6ikgWwwWGG6ZXZxrFqGKeYcrKK6PJWd1isANFWKmoaLg
         Bal   : 6000000 (600000000000000 raw) / Required: 6000000 (600000000000000 raw) -> EXACT 1:1 (100.00%)
     [3] Mint  : 7aqnxDJDJ75AXMFnwrzirjEpgJuTj6qPSTJZGUXzqgA1 [SPL] (decimals=9, units/share=1000000000)
         Vault : Bduo2cYnhL8D36DcxsLa4X2M74JL5A5athqL4ZB7bdWj
         Bal   : 6000000 (6000000000000000 raw) / Required: 6000000 (6000000000000000 raw) -> EXACT 1:1 (100.00%)

 ETF #2 — LRD22 (Laired Devnet Mixed SPL + Token-2022 ETF)  [PASS] 100% 1:1 BACKED (EXACT)
   ETF PDA      : 61DHT3fif1ymViXhUBe6A6bMGWaokaRz6GQrySvD7dwc
   Share Mint   : CuHTiQZrYTrZZ9n38UELDkc5JrgPZ7HpMafScvh6oUEo
   Live Shares  : 7.000000 (7000000 raw)
   Mint Fee     : 25 bps | Finalized: true | Mint Paused: false
   Custody Vaults (2):
     [1] Mint  : 4FDuG7zEuNCCKtGxYmUXTkhXhuJv4LwdTjqbSoY4NCHN [SPL] (decimals=6, units/share=1000000)
         Vault : AJj9VzwYsNaiHEdQW6toSTu6LYh5vmdQs7HyeUanB3j5
         Bal   : 7000000 (7000000000000 raw) / Required: 7000000 (7000000000000 raw) -> EXACT 1:1 (100.00%)
     [2] Mint  : BHWMwEwuKJtN2mtj5fhCnoj5u1tgK6L2u749LzC5LNXx [Token-2022] (decimals=8, units/share=100000000)
         Vault : 5jGfVLpp1ap9AV839WAspdXmYmciUaewvVb6mXmmQqBb
         Bal   : 7000000 (700000000000000 raw) / Required: 7000000 (700000000000000 raw) -> EXACT 1:1 (100.00%)

------------------------------------------------------------------------------
 VERDICT: PASS — All finalized on-chain ETFs are 100% 1:1 backed (EXACT).
==============================================================================
```

## Reproduce or verify

```bash
# Build v3 SBF binary & deploy/upgrade Devnet
cargo build-sbf --arch v3
./scripts/deploy-devnet.sh                 # uses .keys/devnet-deployer.json (never committed)

# Build SDK & run live read-only Proof-of-Reserve audit
cd sdk && npm run build && npm run verify:devnet

# Machine-readable JSON audit
node sdk/dist/cli.js --rpc https://api.devnet.solana.com --json
```

Exit code is `0` if and only if every finalized on-chain ETF is 100% 1:1 backed across all component custody vaults (`balance >= total_shares * units_per_share`), and `1` if any shortfall or RPC error is detected.
