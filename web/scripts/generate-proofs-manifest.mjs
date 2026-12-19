#!/usr/bin/env node
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(__dirname, "..");
const PROOFS_DIR = path.resolve(WEB_DIR, "..", "proofs");
const LAIRED_SUBDIR = path.join(PROOFS_DIR, "Laired");
const OUTPUT_PATH = path.join(WEB_DIR, "src", "data", "proofsManifest.json");
const GITHUB_BASE = "https://github.com/becomelaired/laired/blob/main";

const MODULE_DESCRIPTIONS = {
  Model: "Core state machine, vault accounting types, and protocol transition semantics",
  Invariants: "Primary 1:1 solvency and supply conservation predicates",
  Theorems: "Main preservation proofs across mint, redeem, and basket lifecycle operations",
  Bounds: "Checked u64 arithmetic, overflow bounds, and fee cap safety lemmas",
  MultiHolder: "Multi-holder conservation and fair proportional redemption invariants",
  TraceInvariants: "Inductive preservation over arbitrary multi-step execution traces",
  FeeAccounting: "Exact integer fee split conservation (userShares + feeShares = totalShares)",
  PauseAndGovernance: "Unconditional redeem liveness under pause and zero-withdrawal authority bounds",
  Token2022Safety: "Strict Token-2022 extension whitelist and custody-safety proofs",
};

const MODULE_ORDER = [
  "Model",
  "Invariants",
  "Theorems",
  "Bounds",
  "MultiHolder",
  "TraceInvariants",
  "FeeAccounting",
  "PauseAndGovernance",
  "Token2022Safety",
];

const THEOREM_LINE_RE = /^(theorem|lemma)\s+([A-Za-z0-9_']+)(.*)$/;
const SORRY_RE = /\bsorry\b/g;
const ADMIT_RE = /\badmit\b/g;
const AXIOM_RE = /\baxiom\b/g;

function countMatches(text, re) {
  const m = text.match(re);
  return m ? m.length : 0;
}

function parseModule(absPath, fileName) {
  const src = readFileSync(absPath, "utf8");
  const lines = src.split(/\r?\n/);
  const moduleName = fileName.replace(/\.lean$/, "");
  const relFile = `proofs/Laired/${fileName}`;
  const githubUrl = `${GITHUB_BASE}/${relFile}`;

  const theorems = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const match = line.match(THEOREM_LINE_RE);
    if (match) {
      const kind = match[1];
      const name = match[2];
      const lineNumber = i + 1;

      // Capture preceding doc comment (/-- ... -/ or -- ...) if immediately above
      let doc = "";
      let j = i - 1;
      const docLines = [];
      while (j >= 0) {
        const prev = lines[j].trim();
        if (prev.startsWith("--") && !prev.startsWith("-- ===")) {
          docLines.unshift(prev.replace(/^--\s?/, ""));
          j--;
        } else if (prev.endsWith("-/")) {
          const block = [];
          while (j >= 0) {
            const cur = lines[j].trim();
            block.unshift(cur);
            if (cur.startsWith("/--") || cur.startsWith("/-")) {
              break;
            }
            j--;
          }
          doc = block
            .join(" ")
            .replace(/^\/-+\s*/, "")
            .replace(/\s*-\/$/, "")
            .replace(/\s+/g, " ")
            .trim();
          break;
        } else {
          break;
        }
      }
      if (!doc && docLines.length > 0) {
        doc = docLines.join(" ").replace(/\s+/g, " ").trim();
      }

      theorems.push({
        name,
        kind,
        module: moduleName,
        line: lineNumber,
        githubUrl: `${githubUrl}#L${lineNumber}`,
        doc: doc || null,
      });
    }
  }

  return {
    module: moduleName,
    file: relFile,
    githubUrl,
    description: MODULE_DESCRIPTIONS[moduleName] || "Formal verification module",
    theoremCount: theorems.length,
    sorryCount: countMatches(src, SORRY_RE),
    admitCount: countMatches(src, ADMIT_RE),
    axiomCount: countMatches(src, AXIOM_RE),
    theorems,
  };
}

if (!existsSync(LAIRED_SUBDIR)) {
  console.error(`ERROR: Missing Lean 4 proofs directory at ${LAIRED_SUBDIR}`);
  process.exit(1);
}

const files = readdirSync(LAIRED_SUBDIR).filter((f) => f.endsWith(".lean"));
files.sort((a, b) => {
  const ma = a.replace(/\.lean$/, "");
  const mb = b.replace(/\.lean$/, "");
  const ia = MODULE_ORDER.indexOf(ma);
  const ib = MODULE_ORDER.indexOf(mb);
  if (ia !== -1 && ib !== -1) return ia - ib;
  if (ia !== -1) return -1;
  if (ib !== -1) return 1;
  return ma.localeCompare(mb);
});

const modules = files.map((f) => parseModule(path.join(LAIRED_SUBDIR, f), f));
const totalTheorems = modules.reduce((acc, m) => acc + m.theoremCount, 0);
const sorryCount = modules.reduce((acc, m) => acc + m.sorryCount, 0);
const admitCount = modules.reduce((acc, m) => acc + m.admitCount, 0);
const axiomCount = modules.reduce((acc, m) => acc + m.axiomCount, 0);

const manifest = {
  generatedAt: new Date().toISOString(),
  moduleCount: modules.length,
  theoremCount: totalTheorems,
  sorryCount,
  admitCount,
  axiomCount,
  zeroSorryVerified: sorryCount === 0 && admitCount === 0 && axiomCount === 0 && totalTheorems > 0,
  modules,
};

mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
writeFileSync(OUTPUT_PATH, JSON.stringify(manifest, null, 2) + "\n", "utf8");
console.log(
  `Generated ${path.relative(WEB_DIR, OUTPUT_PATH)}: ${manifest.moduleCount} modules, ${manifest.theoremCount} theorems (sorry=${sorryCount}, admit=${admitCount}, axiom=${axiomCount})`
);
