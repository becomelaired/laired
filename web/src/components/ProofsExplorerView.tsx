import { useMemo, useState } from "react";
import { Search, ExternalLink, ShieldCheck, FileCode2 } from "lucide-react";
import proofsManifest from "../data/proofsManifest.json";
import { GITHUB_URL } from "../lib/constants";

interface TheoremEntry {
  name: string;
  kind: string;
  module: string;
  line: number;
  githubUrl: string;
  doc: string | null;
}

interface ModuleEntry {
  module: string;
  file: string;
  githubUrl: string;
  description: string;
  theoremCount: number;
  sorryCount: number;
  admitCount: number;
  axiomCount: number;
  theorems: TheoremEntry[];
}

interface ProofsManifest {
  generatedAt: string;
  moduleCount: number;
  theoremCount: number;
  sorryCount: number;
  admitCount: number;
  axiomCount: number;
  zeroSorryVerified: boolean;
  modules: ModuleEntry[];
}

const manifest = proofsManifest as ProofsManifest;

export function ProofsExplorerView() {
  const [selectedModule, setSelectedModule] = useState<string>("ALL");
  const [query, setQuery] = useState<string>("");

  const allTheorems = useMemo(
    () => manifest.modules.flatMap((m) => m.theorems),
    []
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allTheorems.filter((t) => {
      if (selectedModule !== "ALL" && t.module !== selectedModule) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.module.toLowerCase().includes(q) ||
        (t.doc && t.doc.toLowerCase().includes(q))
      );
    });
  }, [allTheorems, selectedModule, query]);

  const activeModuleMeta = useMemo(
    () => manifest.modules.find((m) => m.module === selectedModule) ?? null,
    [selectedModule]
  );

  return (
    <section className="space-y-6">
      {/* Verification Audit Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#222228] bg-[#0A0A0C] p-6">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-display text-lg font-semibold text-white">
              Lean 4 Formal Verification Explorer
            </h2>
            <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-0.5 font-mono-tabular text-[11px] font-semibold text-emerald-400">
              <ShieldCheck className="h-3.5 w-3.5" />
              {manifest.sorryCount} sorry · {manifest.admitCount} admit · {manifest.axiomCount} custom axioms
            </span>
          </div>
          <p className="mt-1 text-xs text-[#9A9AA6]">
            Every theorem below is auto-indexed directly from{" "}
            <span className="font-mono-tabular text-white/85">proofs/Laired/*.lean</span>{" "}
            ({manifest.theoremCount} machine-checked theorems across {manifest.moduleCount} modules).
          </p>
        </div>

        <a
          href={`${GITHUB_URL}/tree/main/proofs/Laired`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-2 rounded-md border border-[#222228] bg-[#111114] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:border-[#FF2A85]"
        >
          <FileCode2 className="h-3.5 w-3.5 text-[#FF2A85]" />
          <span>Inspect proofs/Laired on GitHub</span>
          <ExternalLink className="h-3 w-3 text-[#9A9AA6]" />
        </a>
      </div>

      {/* Module Filter Pills */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setSelectedModule("ALL")}
          className={`rounded-md border px-2.5 py-1 font-mono-tabular text-[11px] font-medium transition-colors cursor-pointer ${
            selectedModule === "ALL"
              ? "border-[#FF2A85] bg-[#FF2A85]/15 text-white"
              : "border-[#222228] bg-[#0A0A0C] text-[#9A9AA6] hover:text-white"
          }`}
        >
          All Modules ({manifest.theoremCount})
        </button>
        {manifest.modules.map((m) => (
          <button
            key={m.module}
            type="button"
            onClick={() => setSelectedModule(m.module)}
            className={`rounded-md border px-2.5 py-1 font-mono-tabular text-[11px] font-medium transition-colors cursor-pointer ${
              selectedModule === m.module
                ? "border-[#FF2A85] bg-[#FF2A85]/15 text-white"
                : "border-[#222228] bg-[#0A0A0C] text-[#9A9AA6] hover:text-white"
            }`}
          >
            {m.module} ({m.theoremCount})
          </button>
        ))}
      </div>

      {/* Active Module Description + Search */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="relative min-w-[260px] flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9A9AA6]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search 139 theorem names or invariants…"
            className="w-full rounded-lg border border-[#222228] bg-[#0A0A0C] py-2 pl-10 pr-4 font-mono-tabular text-xs text-white placeholder-[#5C5C68] focus:border-[#FF2A85] focus:outline-none"
          />
        </div>
        <div className="flex items-center gap-3 text-xs text-[#9A9AA6]">
          {activeModuleMeta && (
            <span className="hidden lg:inline">{activeModuleMeta.description}</span>
          )}
          <span className="font-mono-tabular text-white">
            Showing {filtered.length} / {manifest.theoremCount}
          </span>
        </div>
      </div>

      {/* Theorems Table */}
      <div className="overflow-hidden rounded-xl border border-[#222228] bg-[#0A0A0C]">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-[#1E1E24] bg-[#070709] text-[10px] font-semibold uppercase tracking-wider text-[#9A9AA6]">
                <th className="px-5 py-3">Module</th>
                <th className="px-4 py-3">Theorem / Lemma</th>
                <th className="px-4 py-3">Line</th>
                <th className="px-5 py-3 text-right">Source</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#18181E] text-xs">
              {filtered.map((t) => (
                <tr
                  key={`${t.module}:${t.name}:${t.line}`}
                  className="transition-colors hover:bg-[#111114]/70"
                >
                  <td className="px-5 py-3 whitespace-nowrap">
                    <span className="rounded border border-[#26262F] bg-[#141418] px-2 py-0.5 font-mono-tabular text-[10px] font-medium text-[#D0D0DA]">
                      {t.module}.lean
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-[#FF2A85]/12 px-1.5 py-0.5 font-mono-tabular text-[10px] text-[#FF2A85]">
                        {t.kind}
                      </span>
                      <span className="font-mono-tabular font-medium text-white">
                        {t.name}
                      </span>
                    </div>
                    {t.doc && (
                      <p className="mt-1 text-[11px] leading-snug text-[#9A9AA6]">
                        {t.doc}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap font-mono-tabular text-[#9A9AA6]">
                    L{t.line}
                  </td>
                  <td className="px-5 py-3 whitespace-nowrap text-right">
                    <a
                      href={t.githubUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-mono-tabular text-[#9A9AA6] hover:text-[#FF2A85]"
                    >
                      <span>GitHub</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td
                    colSpan={4}
                    className="px-6 py-10 text-center text-xs text-[#9A9AA6]"
                  >
                    No theorems match &ldquo;{query}&rdquo;.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
