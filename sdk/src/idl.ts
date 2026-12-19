import { PublicKey } from "@solana/web3.js";
import type { Idl } from "@coral-xyz/anchor";

export const LAIRED_PROGRAM_ID = new PublicKey("2Njr9R9SPE3EJrVMUD8RDy23Gm3P6LBFyoCxUWRmwRSg");

export const LAIRED_IDL: Idl = {
  "address": "2Njr9R9SPE3EJrVMUD8RDy23Gm3P6LBFyoCxUWRmwRSg",
  "metadata": {
    "name": "laired",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Laired — Permissionless 1:1 backed on-chain ETFs on Solana"
  },
  "instructions": [
    {
      "name": "add_component",
      "discriminator": [
        239,
        254,
        163,
        182,
        226,
        212,
        6,
        27
      ],
      "accounts": [
        {
          "name": "creator",
          "writable": true,
          "signer": true,
          "relations": [
            "etf"
          ]
        },
        {
          "name": "etf",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  116,
                  102
                ]
              },
              {
                "kind": "account",
                "path": "etf.etf_id",
                "account": "EtfBasket"
              }
            ]
          }
        },
        {
          "name": "component_mint"
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "etf"
              },
              {
                "kind": "account",
                "path": "component_mint"
              }
            ]
          }
        },
        {
          "name": "token_program"
        },
        {
          "name": "system_program",
          "address": "11111111111111111111111111111111"
        },
        {
          "name": "rent",
          "address": "SysvarRent111111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "units_per_share",
          "type": "u64"
        }
      ]
    },
    {
      "name": "create_etf",
      "discriminator": [
        210,
        255,
        162,
        136,
        167,
        106,
        173,
        169
      ],
      "accounts": [
        {
          "name": "creator",
          "writable": true,
          "signer": true
        },
        {
          "name": "protocol_config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "etf",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  116,
                  102
                ]
              },
              {
                "kind": "arg",
                "path": "etf_id"
              }
            ]
          }
        },
        {
          "name": "etf_mint",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  116,
                  102,
                  95,
                  109,
                  105,
                  110,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "etf"
              }
            ]
          }
        },
        {
          "name": "token_program",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "system_program",
          "address": "11111111111111111111111111111111"
        },
        {
          "name": "rent",
          "address": "SysvarRent111111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "etf_id",
          "type": "u64"
        },
        {
          "name": "name",
          "type": "string"
        },
        {
          "name": "symbol",
          "type": "string"
        },
        {
          "name": "mint_fee_bps",
          "type": "u16"
        },
        {
          "name": "allow_issuer_controlled",
          "type": "bool"
        }
      ]
    },
    {
      "name": "finalize_etf",
      "discriminator": [
        210,
        128,
        226,
        141,
        110,
        150,
        46,
        179
      ],
      "accounts": [
        {
          "name": "creator",
          "signer": true,
          "relations": [
            "etf"
          ]
        },
        {
          "name": "etf",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  116,
                  102
                ]
              },
              {
                "kind": "account",
                "path": "etf.etf_id",
                "account": "EtfBasket"
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "initialize_protocol",
      "discriminator": [
        188,
        233,
        252,
        106,
        134,
        146,
        202,
        91
      ],
      "accounts": [
        {
          "name": "authority",
          "writable": true,
          "signer": true
        },
        {
          "name": "protocol_config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "system_program",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "treasury",
          "type": "pubkey"
        },
        {
          "name": "max_mint_fee_bps",
          "type": "u16"
        }
      ]
    },
    {
      "name": "mint_shares",
      "discriminator": [
        24,
        196,
        132,
        0,
        183,
        158,
        216,
        142
      ],
      "accounts": [
        {
          "name": "user",
          "writable": true,
          "signer": true
        },
        {
          "name": "protocol_config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "etf",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  116,
                  102
                ]
              },
              {
                "kind": "account",
                "path": "etf.etf_id",
                "account": "EtfBasket"
              }
            ]
          }
        },
        {
          "name": "etf_mint",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  116,
                  102,
                  95,
                  109,
                  105,
                  110,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "etf"
              }
            ]
          }
        },
        {
          "name": "user_etf_account",
          "writable": true
        },
        {
          "name": "treasury_etf_account",
          "docs": [
            "Treasury ETF token account receiving protocol mint fee shares when fee_shares > 0."
          ],
          "writable": true
        },
        {
          "name": "token_program",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "token_2022_program",
          "address": "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
        }
      ],
      "args": [
        {
          "name": "shares",
          "type": "u64"
        }
      ]
    },
    {
      "name": "redeem_shares",
      "discriminator": [
        239,
        154,
        224,
        89,
        240,
        196,
        42,
        187
      ],
      "accounts": [
        {
          "name": "user",
          "writable": true,
          "signer": true
        },
        {
          "name": "etf",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  116,
                  102
                ]
              },
              {
                "kind": "account",
                "path": "etf.etf_id",
                "account": "EtfBasket"
              }
            ]
          }
        },
        {
          "name": "etf_mint",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  116,
                  102,
                  95,
                  109,
                  105,
                  110,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "etf"
              }
            ]
          }
        },
        {
          "name": "user_etf_account",
          "writable": true
        },
        {
          "name": "token_program",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "token_2022_program",
          "address": "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
        }
      ],
      "args": [
        {
          "name": "shares",
          "type": "u64"
        }
      ]
    },
    {
      "name": "set_etf_mint_paused",
      "discriminator": [
        57,
        186,
        174,
        133,
        53,
        91,
        240,
        203
      ],
      "accounts": [
        {
          "name": "caller",
          "signer": true
        },
        {
          "name": "protocol_config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "etf",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  116,
                  102
                ]
              },
              {
                "kind": "account",
                "path": "etf.etf_id",
                "account": "EtfBasket"
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "paused",
          "type": "bool"
        }
      ]
    },
    {
      "name": "set_global_mint_paused",
      "discriminator": [
        114,
        15,
        87,
        21,
        204,
        167,
        199,
        108
      ],
      "accounts": [
        {
          "name": "authority",
          "signer": true,
          "relations": [
            "protocol_config"
          ]
        },
        {
          "name": "protocol_config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "paused",
          "type": "bool"
        }
      ]
    },
    {
      "name": "update_protocol_config",
      "discriminator": [
        197,
        97,
        123,
        54,
        221,
        168,
        11,
        135
      ],
      "accounts": [
        {
          "name": "authority",
          "signer": true,
          "relations": [
            "protocol_config"
          ]
        },
        {
          "name": "protocol_config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "new_authority",
          "type": {
            "option": "pubkey"
          }
        },
        {
          "name": "new_treasury",
          "type": {
            "option": "pubkey"
          }
        },
        {
          "name": "new_max_mint_fee_bps",
          "type": {
            "option": "u16"
          }
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "EtfBasket",
      "discriminator": [
        230,
        248,
        235,
        17,
        248,
        83,
        153,
        173
      ]
    },
    {
      "name": "ProtocolConfig",
      "discriminator": [
        207,
        91,
        250,
        28,
        152,
        179,
        215,
        209
      ]
    }
  ],
  "events": [
    {
      "name": "ComponentAdded",
      "discriminator": [
        37,
        195,
        49,
        197,
        119,
        85,
        60,
        92
      ]
    },
    {
      "name": "EtfCreated",
      "discriminator": [
        25,
        253,
        51,
        125,
        202,
        40,
        222,
        224
      ]
    },
    {
      "name": "EtfFinalized",
      "discriminator": [
        118,
        52,
        121,
        68,
        129,
        192,
        236,
        181
      ]
    },
    {
      "name": "EtfMintPauseUpdated",
      "discriminator": [
        166,
        73,
        21,
        36,
        97,
        54,
        100,
        195
      ]
    },
    {
      "name": "GlobalMintPauseUpdated",
      "discriminator": [
        216,
        129,
        129,
        120,
        54,
        2,
        218,
        203
      ]
    },
    {
      "name": "ProtocolConfigUpdated",
      "discriminator": [
        20,
        99,
        32,
        237,
        111,
        86,
        195,
        199
      ]
    },
    {
      "name": "ProtocolInitialized",
      "discriminator": [
        173,
        122,
        168,
        254,
        9,
        118,
        76,
        132
      ]
    },
    {
      "name": "SharesMinted",
      "discriminator": [
        127,
        139,
        238,
        41,
        118,
        47,
        122,
        39
      ]
    },
    {
      "name": "SharesRedeemed",
      "discriminator": [
        232,
        166,
        7,
        56,
        67,
        19,
        42,
        117
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "Unauthorized",
      "msg": "Unauthorized caller for this operation"
    },
    {
      "code": 6001,
      "name": "FeeTooHigh",
      "msg": "Mint fee basis points exceeds protocol maximum (100 bps)"
    },
    {
      "code": 6002,
      "name": "InvalidName",
      "msg": "ETF name must be between 1 and 48 bytes"
    },
    {
      "code": 6003,
      "name": "InvalidSymbol",
      "msg": "ETF symbol must be between 1 and 12 bytes"
    },
    {
      "code": 6004,
      "name": "ZeroUnitsPerShare",
      "msg": "Component units_per_share must be greater than zero"
    },
    {
      "code": 6005,
      "name": "MaxComponentsReached",
      "msg": "ETF basket already has the maximum number of components (8)"
    },
    {
      "code": 6006,
      "name": "DuplicateComponentMint",
      "msg": "Duplicate component mint in ETF basket"
    },
    {
      "code": 6007,
      "name": "InvalidComponentMint",
      "msg": "Component mint cannot be the ETF share mint itself"
    },
    {
      "code": 6008,
      "name": "EtfAlreadyFinalized",
      "msg": "ETF basket is already finalized and immutable"
    },
    {
      "code": 6009,
      "name": "EtfNotFinalized",
      "msg": "ETF basket must be finalized before minting or redeeming"
    },
    {
      "code": 6010,
      "name": "EmptyBasket",
      "msg": "ETF basket must have at least one component before finalization"
    },
    {
      "code": 6011,
      "name": "ZeroShares",
      "msg": "Share amount must be greater than zero"
    },
    {
      "code": 6012,
      "name": "MintPaused",
      "msg": "Minting is currently paused for this ETF or globally"
    },
    {
      "code": 6013,
      "name": "InsufficientTotalShares",
      "msg": "Insufficient total shares in circulation for redemption"
    },
    {
      "code": 6014,
      "name": "InvalidRemainingAccounts",
      "msg": "Remaining accounts count must equal 2 * component_count"
    },
    {
      "code": 6015,
      "name": "InvalidVaultAccount",
      "msg": "Vault account does not match ETF component custody vault PDA"
    },
    {
      "code": 6016,
      "name": "AccountNotWritable",
      "msg": "Vault account must be writable"
    },
    {
      "code": 6017,
      "name": "InvalidTreasuryAccount",
      "msg": "Treasury ETF token account owner or mint mismatch"
    },
    {
      "code": 6018,
      "name": "MathOverflow",
      "msg": "Arithmetic overflow or underflow"
    },
    {
      "code": 6019,
      "name": "BackingInvariantViolated",
      "msg": "Custody vault balance violates 1:1 backing invariant"
    },
    {
      "code": 6020,
      "name": "UnsupportedTokenExtension",
      "msg": "Token-2022 mint carries an extension that violates 1:1 custody safety"
    },
    {
      "code": 6021,
      "name": "InvalidTokenProgram",
      "msg": "Account is not owned by a supported SPL token program"
    },
    {
      "code": 6022,
      "name": "InvalidComponentMintAccount",
      "msg": "Component mint account in remaining accounts does not match ETF component mint"
    }
  ],
  "types": [
    {
      "name": "ComponentAdded",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "etf",
            "type": "pubkey"
          },
          {
            "name": "etf_id",
            "type": "u64"
          },
          {
            "name": "index",
            "type": "u8"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "vault",
            "type": "pubkey"
          },
          {
            "name": "units_per_share",
            "type": "u64"
          },
          {
            "name": "decimals",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "EtfBasket",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "etf_id",
            "type": "u64"
          },
          {
            "name": "creator",
            "type": "pubkey"
          },
          {
            "name": "name",
            "type": "string"
          },
          {
            "name": "symbol",
            "type": "string"
          },
          {
            "name": "etf_mint",
            "type": "pubkey"
          },
          {
            "name": "total_shares",
            "type": "u64"
          },
          {
            "name": "mint_fee_bps",
            "type": "u16"
          },
          {
            "name": "mint_paused",
            "type": "bool"
          },
          {
            "name": "finalized",
            "type": "bool"
          },
          {
            "name": "component_count",
            "type": "u8"
          },
          {
            "name": "components",
            "type": {
              "array": [
                {
                  "defined": {
                    "name": "EtfComponent"
                  }
                },
                8
              ]
            }
          },
          {
            "name": "etf_mint_bump",
            "type": "u8"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "allow_issuer_controlled",
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "EtfComponent",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "vault",
            "type": "pubkey"
          },
          {
            "name": "units_per_share",
            "docs": [
              "Exact raw base units of this component SPL token backing 1 raw share unit of etf_mint.",
              "Since ETF shares have 6 decimals, 1 whole UI ETF share requires 10^6 * units_per_share raw base units."
            ],
            "type": "u64"
          },
          {
            "name": "decimals",
            "type": "u8"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "EtfCreated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "etf",
            "type": "pubkey"
          },
          {
            "name": "etf_id",
            "type": "u64"
          },
          {
            "name": "creator",
            "type": "pubkey"
          },
          {
            "name": "etf_mint",
            "type": "pubkey"
          },
          {
            "name": "name",
            "type": "string"
          },
          {
            "name": "symbol",
            "type": "string"
          },
          {
            "name": "mint_fee_bps",
            "type": "u16"
          },
          {
            "name": "allow_issuer_controlled",
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "EtfFinalized",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "etf",
            "type": "pubkey"
          },
          {
            "name": "etf_id",
            "type": "u64"
          },
          {
            "name": "component_count",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "EtfMintPauseUpdated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "etf",
            "type": "pubkey"
          },
          {
            "name": "etf_id",
            "type": "u64"
          },
          {
            "name": "mint_paused",
            "type": "bool"
          },
          {
            "name": "updated_by",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "GlobalMintPauseUpdated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "global_mint_paused",
            "type": "bool"
          },
          {
            "name": "updated_by",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "ProtocolConfig",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "authority",
            "type": "pubkey"
          },
          {
            "name": "treasury",
            "type": "pubkey"
          },
          {
            "name": "max_mint_fee_bps",
            "type": "u16"
          },
          {
            "name": "global_mint_paused",
            "type": "bool"
          },
          {
            "name": "etf_count",
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "ProtocolConfigUpdated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "authority",
            "type": "pubkey"
          },
          {
            "name": "treasury",
            "type": "pubkey"
          },
          {
            "name": "max_mint_fee_bps",
            "type": "u16"
          }
        ]
      }
    },
    {
      "name": "ProtocolInitialized",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "authority",
            "type": "pubkey"
          },
          {
            "name": "treasury",
            "type": "pubkey"
          },
          {
            "name": "max_mint_fee_bps",
            "type": "u16"
          }
        ]
      }
    },
    {
      "name": "SharesMinted",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "etf",
            "type": "pubkey"
          },
          {
            "name": "etf_id",
            "type": "u64"
          },
          {
            "name": "user",
            "type": "pubkey"
          },
          {
            "name": "total_shares_minted",
            "type": "u64"
          },
          {
            "name": "user_shares",
            "type": "u64"
          },
          {
            "name": "fee_shares",
            "type": "u64"
          },
          {
            "name": "new_total_shares",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "SharesRedeemed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "etf",
            "type": "pubkey"
          },
          {
            "name": "etf_id",
            "type": "u64"
          },
          {
            "name": "user",
            "type": "pubkey"
          },
          {
            "name": "shares_burned",
            "type": "u64"
          },
          {
            "name": "new_total_shares",
            "type": "u64"
          }
        ]
      }
    }
  ]
} as unknown as Idl;
