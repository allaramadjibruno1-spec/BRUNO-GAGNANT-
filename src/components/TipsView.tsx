import React, { useEffect, useMemo, useState } from 'react';
import { Calculator, CheckCircle2, Circle, ChevronDown, ChevronUp } from 'lucide-react';
import { StrategyTip, TipCategory } from '../types';

interface TipsViewProps {
  tips: StrategyTip[];
  masteredTipIds: string[];
  onToggleMasteredTip: (id: string) => void;
  defaultBankroll: number;
  defaultRisk: 'prudent' | 'equilibre' | 'dynamique';
}

const TIP_CATEGORIES: TipCategory[] = [
  'Toutes',
  'Gestion de capital',
  'Analyse tactique',
  'Psychologie',
];

const RISK_PERCENTAGES: Record<'prudent' | 'equilibre' | 'dynamique', { label: string; pct: number }> = {
  prudent: { label: 'Prudent (1 %)', pct: 0.01 },
  equilibre: { label: 'Équilibré (3 %)', pct: 0.03 },
  dynamique: { label: 'Dynamique (5 %)', pct: 0.05 },
};

export const TipsView: React.FC<TipsViewProps> = ({
  tips,
  masteredTipIds,
  onToggleMasteredTip,
  defaultBankroll,
  defaultRisk,
}) => {
  const [category, setCategory] = useState<TipCategory>('Toutes');
  const [expandedTipId, setExpandedTipId] = useState<string | null>(tips[0]?.id ?? null);

  // Interactive Stake Calculator State
  const [capital, setCapital] = useState<number>(defaultBankroll);
  const [risk, setRisk] = useState<'prudent' | 'equilibre' | 'dynamique'>(defaultRisk);
  const [odds, setOdds] = useState<number>(1.85);

  useEffect(() => {
    setCapital(defaultBankroll);
  }, [defaultBankroll]);

  useEffect(() => {
    setRisk(defaultRisk);
  }, [defaultRisk]);

  const recommendedStake = useMemo(() => {
    const safeCap = Number.isFinite(capital) && capital > 0 ? capital : 0;
    return safeCap * RISK_PERCENTAGES[risk].pct;
  }, [capital, risk]);

  const potentialReturn = useMemo(() => {
    const safeOdds = Number.isFinite(odds) && odds >= 1 ? odds : 1;
    return recommendedStake * safeOdds;
  }, [recommendedStake, odds]);

  const netProfit = Math.max(0, potentialReturn - recommendedStake);

  const filteredTips = useMemo(
    () => tips.filter((t) => category === 'Toutes' || t.category === category),
    [tips, category]
  );

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0F1F18] dark:text-white">
          Astuces : conseils et stratégies
        </h1>
        <p className="mt-1 text-sm sm:text-base text-slate-600 dark:text-slate-300">
          Outils pratiques et principes éprouvés pour structurer vos analyses et protéger votre budget.
        </p>
      </div>

      {/* Interactive Bankroll & Stake Calculator */}
      <section
        aria-labelledby="calculator-title"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-7 space-y-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Calculator className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="calculator-title"
                className="font-display text-lg sm:text-xl font-bold text-[#0F1F18] dark:text-white"
              >
                Calculateur de mise maîtrisée
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Ajustez votre capital, votre profil de risque et la cote visée
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="calc-capital"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Capital total (€)
              </label>
              <input
                id="calc-capital"
                type="number"
                min={10}
                max={100000}
                step={10}
                value={capital}
                onChange={(e) => setCapital(Math.max(0, Number(e.target.value)))}
                className="w-full min-h-[46px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono-data text-base font-semibold text-[#0F1F18] dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label
                htmlFor="calc-odds"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Cote du pronostic
              </label>
              <input
                id="calc-odds"
                type="number"
                min={1.01}
                max={50}
                step={0.05}
                value={odds}
                onChange={(e) => setOdds(Math.max(1.01, Number(e.target.value)))}
                className="w-full min-h-[46px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono-data text-base font-semibold text-[#0F1F18] dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div className="sm:col-span-2">
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Profil de gestion
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(['prudent', 'equilibre', 'dynamique'] as const).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setRisk(key)}
                    className={`min-h-[44px] px-2.5 py-2 rounded-xl text-xs sm:text-sm font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                      risk === key
                        ? 'border-emerald-700 bg-emerald-700 text-white dark:border-emerald-500 dark:bg-emerald-500 dark:text-slate-950'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {RISK_PERCENTAGES[key].label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Live Calculated Results */}
          <div className="lg:col-span-5 grid grid-cols-3 lg:grid-cols-1 gap-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 rounded-xl p-4">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between">
              <span className="text-xs text-slate-600 dark:text-slate-300">Mise conseillée</span>
              <span className="font-mono-data text-lg sm:text-xl font-extrabold text-[#0F1F18] dark:text-white">
                {recommendedStake.toFixed(2)} €
              </span>
            </div>
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between lg:pt-2.5 lg:border-t lg:border-slate-200 dark:lg:border-slate-700">
              <span className="text-xs text-slate-600 dark:text-slate-300">Gain brut</span>
              <span className="font-mono-data text-lg sm:text-xl font-bold text-[#0F1F18] dark:text-white">
                {potentialReturn.toFixed(2)} €
              </span>
            </div>
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between lg:pt-2.5 lg:border-t lg:border-slate-200 dark:lg:border-slate-700">
              <span className="text-xs text-slate-600 dark:text-slate-300">Bénéfice net</span>
              <span className="font-mono-data text-lg sm:text-xl font-extrabold text-emerald-700 dark:text-emerald-400">
                +{netProfit.toFixed(2)} €
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Guides & Strategies List */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="font-display text-xl font-bold text-[#0F1F18] dark:text-white">
            Méthodes et guides pratiques ({masteredTipIds.length}/{tips.length} maîtrisés)
          </h2>

          <div className="flex items-center gap-2 overflow-x-auto max-w-full scrollbar-none">
            {TIP_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`min-h-[44px] px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  category === cat
                    ? 'bg-emerald-700 text-white dark:bg-emerald-500 dark:text-slate-950'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          {filteredTips.map((tip) => {
            const isExpanded = expandedTipId === tip.id;
            const isMastered = masteredTipIds.includes(tip.id);
            return (
              <article
                key={tip.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden"
              >
                <div className="p-5 sm:p-6 flex items-start justify-between gap-4">
                  <button
                    type="button"
                    onClick={() => setExpandedTipId(isExpanded ? null : tip.id)}
                    className="flex-1 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 rounded-lg"
                    aria-expanded={isExpanded}
                  >
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      {tip.orderLabel} · {tip.category} · Niveau {tip.level.toLowerCase()}
                    </p>
                    <h3 className="mt-1.5 font-display text-lg sm:text-xl font-bold text-[#0F1F18] dark:text-white">
                      {tip.title}
                    </h3>
                    <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      {tip.summary}
                    </p>
                  </button>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleMasteredTip(tip.id)}
                      aria-label={
                        isMastered
                          ? 'Marquer comme non maîtrisée'
                          : 'Marquer cette stratégie comme maîtrisée'
                      }
                      className={`min-w-[44px] min-h-[44px] px-3 inline-flex items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                        isMastered
                          ? 'border-emerald-700 bg-emerald-50 text-emerald-800 dark:border-emerald-500 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {isMastered ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span className="hidden sm:inline">Maîtrisée</span>
                        </>
                      ) : (
                        <>
                          <Circle className="w-4 h-4 shrink-0" />
                          <span className="hidden sm:inline">À valider</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setExpandedTipId(isExpanded ? null : tip.id)}
                      aria-label={isExpanded ? 'Réduire le guide' : 'Déplier le guide'}
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      {isExpanded ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="px-5 sm:px-6 pb-6 pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4">
                    <div>
                      <h4 className="text-xs font-bold text-slate-500 dark:text-slate-400">
                        Plan d’action en 3 étapes
                      </h4>
                      <ol className="mt-2 space-y-2">
                        {tip.steps.map((step, idx) => (
                          <li
                            key={idx}
                            className="text-sm text-slate-700 dark:text-slate-200 flex gap-2.5 leading-relaxed"
                          >
                            <span className="font-mono-data text-xs font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                              {idx + 1}.
                            </span>
                            <span>{step}</span>
                          </li>
                        ))}
                      </ol>
                    </div>

                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                      <p className="text-xs font-bold text-[#0F1F18] dark:text-white">
                        Exemple concret
                      </p>
                      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                        {tip.practicalExample}
                      </p>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
};
