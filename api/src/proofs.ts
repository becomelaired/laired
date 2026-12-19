import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export interface LeanProofModule {
  module: string;
  file: string;
  theoremCount: number;
  theorems: string[];
  sorryCount: number;
  admitCount: number;
  axiomCount: number;
}

export interface LeanProofsSummary {
  proofsDir: string;
  available: boolean;
  moduleCount: number;
  theoremCount: number;
  sorryCount: number;
  admitCount: number;
  axiomCount: number;
  zeroSorryVerified: boolean;
  modules: LeanProofModule[];
}

const THEOREM_RE = /^(?:theorem|lemma)\s+([A-Za-z0-9_']+)/gm;
const SORRY_RE = /\bsorry\b/g;
const ADMIT_RE = /\badmit\b/g;
const AXIOM_RE = /\baxiom\b/g;

function countMatches(text: string, re: RegExp): number {
  const matches = text.match(re);
  return matches ? matches.length : 0;
}

function parseLeanFile(absPath: string, relFile: string, moduleName: string): LeanProofModule {
  const src = readFileSync(absPath, "utf8");
  const theorems: string[] = [];
  for (const match of src.matchAll(THEOREM_RE)) {
    if (match[1]) {
      theorems.push(match[1]);
    }
  }
  return {
    module: moduleName,
    file: relFile,
    theoremCount: theorems.length,
    theorems,
    sorryCount: countMatches(src, SORRY_RE),
    admitCount: countMatches(src, ADMIT_RE),
    axiomCount: countMatches(src, AXIOM_RE),
  };
}

/**
 * Parses real Lean 4 proof modules from `proofs/Laired.lean` and `proofs/Laired/*.lean`.
 */
export function loadLeanProofs(proofsDir: string): LeanProofsSummary {
  const lairedSubdir = path.join(proofsDir, "Laired");
  const rootFile = path.join(proofsDir, "Laired.lean");

  if (!existsSync(lairedSubdir)) {
    return {
      proofsDir,
      available: false,
      moduleCount: 0,
      theoremCount: 0,
      sorryCount: 0,
      admitCount: 0,
      axiomCount: 0,
      zeroSorryVerified: false,
      modules: [],
    };
  }

  const modules: LeanProofModule[] = [];

  if (existsSync(rootFile)) {
    modules.push(parseLeanFile(rootFile, "proofs/Laired.lean", "Laired"));
  }

  const entries = readdirSync(lairedSubdir)
    .filter((name) => name.endsWith(".lean"))
    .sort((a, b) => a.localeCompare(b));

  for (const entry of entries) {
    const absPath = path.join(lairedSubdir, entry);
    const stem = entry.replace(/\.lean$/, "");
    modules.push(parseLeanFile(absPath, `proofs/Laired/${entry}`, `Laired.${stem}`));
  }

  const theoremCount = modules.reduce((sum, m) => sum + m.theoremCount, 0);
  const sorryCount = modules.reduce((sum, m) => sum + m.sorryCount, 0);
  const admitCount = modules.reduce((sum, m) => sum + m.admitCount, 0);
  const axiomCount = modules.reduce((sum, m) => sum + m.axiomCount, 0);

  return {
    proofsDir,
    available: true,
    moduleCount: modules.length,
    theoremCount,
    sorryCount,
    admitCount,
    axiomCount,
    zeroSorryVerified: theoremCount > 0 && sorryCount === 0 && admitCount === 0 && axiomCount === 0,
    modules,
  };
}
