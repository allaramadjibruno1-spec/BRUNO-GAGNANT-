import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  ArrowRight,
  X,
  Search,
  RefreshCw,
  AlertCircle,
  ExternalLink,
} from 'lucide-react';
import { DataAvailabilityStatus, NewsArticle } from '../types';
import { ResilientImage } from './ResilientImage';

interface NewsViewProps {
  status: DataAvailabilityStatus;
  sources: string[];
  statusMessage?: string;
  onRefresh: () => void;
  articles: NewsArticle[];
  savedArticleIds: string[];
  onToggleSaveArticle: (id: string) => void;
  activeArticle: NewsArticle | null;
  onOpenArticle: (article: NewsArticle | null) => void;
}

export const NewsView: React.FC<NewsViewProps> = ({
  status,
  sources,
  statusMessage,
  onRefresh,
  articles,
  savedArticleIds,
  onToggleSaveArticle,
  activeArticle,
  onOpenArticle,
}) => {
  const [category, setCategory] = useState<string>('Toutes');
  const [query, setQuery] = useState('');

  const availableCategories = useMemo(() => {
    const unique = Array.from(new Set(articles.map((a) => a.category).filter(Boolean)));
    return ['Toutes', ...unique];
  }, [articles]);

  useEffect(() => {
    if (category !== 'Toutes' && !availableCategories.includes(category)) {
      setCategory('Toutes');
    }
  }, [availableCategories, category]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return articles.filter((art) => {
      const catOk = category === 'Toutes' || art.category === category;
      const qOk =
        !q ||
        art.title.toLowerCase().includes(q) ||
        art.excerpt.toLowerCase().includes(q) ||
        art.category.toLowerCase().includes(q);
      return catOk && qOk;
    });
  }, [articles, category, query]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0F1F18] dark:text-white">
            Actualités sportives
          </h1>
          <p className="mt-1 text-sm sm:text-base text-slate-600 dark:text-slate-300">
            {status === 'connected' && sources.length > 0
              ? `Sources en direct : ${sources.join(' · ')}`
              : 'Informations sportives provenant exclusivement de flux francophones officiels.'}
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={status === 'loading'}
          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-semibold text-[#0F1F18] dark:text-slate-100 transition-colors disabled:opacity-60 self-start sm:self-auto cursor-pointer"
        >
          <RefreshCw
            className={`w-4 h-4 ${status === 'loading' ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>Actualiser</span>
        </button>
      </div>

      {status === 'loading' ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-2">
          <p className="font-display text-lg font-bold text-[#0F1F18] dark:text-white">
            Chargement des actualités sportives...
          </p>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Synchronisation automatique des flux d’information football.
          </p>
        </div>
      ) : status === 'unavailable' || status === 'error' ? (
        <div
          role="status"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-10 space-y-4"
        >
          <div className="flex items-start gap-3">
            <AlertCircle
              className="w-6 h-6 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div>
              <h2 className="font-display text-xl font-extrabold text-[#0F1F18] dark:text-white">
                Données indisponibles
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                {statusMessage ||
                  'Aucune actualité sportive disponible pour le moment. Aucun article fictif n’est affiché.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            <span>Actualiser les flux</span>
          </button>
        </div>
      ) : (
        <>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-2 overflow-x-auto max-w-full scrollbar-none">
              {availableCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`min-h-[44px] px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    category === cat
                      ? 'bg-emerald-700 text-white dark:bg-emerald-500 dark:text-slate-950'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="relative w-full lg:w-72">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Rechercher une actualité..."
                aria-label="Rechercher dans les actualités"
                className="w-full min-h-[44px] pl-10 pr-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-[#0F1F18] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center">
              <p className="font-display text-lg font-bold text-[#0F1F18] dark:text-white">
                Aucun article disponible pour cette recherche
              </p>
              <button
                type="button"
                onClick={() => {
                  setCategory('Toutes');
                  setQuery('');
                }}
                className="mt-4 inline-flex items-center justify-center min-h-[44px] px-4 py-2 rounded-xl bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 cursor-pointer"
              >
                Afficher toutes les actualités
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filtered.map((article) => {
                const isSaved = savedArticleIds.includes(article.id);
                return (
                  <article
                    key={article.id}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col justify-between"
                  >
                    <div>
                      {article.imagePath && (
                        <div className="aspect-[16/10] bg-slate-900 overflow-hidden">
                          <ResilientImage
                            src={article.imagePath}
                            alt={article.imageAlt}
                            className="w-full h-full object-cover"
                            fallbackLabel={article.sourceName}
                          />
                        </div>
                      )}
                      <div className="p-5">
                        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                          {article.category} · {article.publishedAt} · {article.sourceName}
                        </p>
                        <h3 className="mt-2 font-display text-lg font-bold text-[#0F1F18] dark:text-white leading-snug">
                          {article.title}
                        </h3>
                        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-3">
                          {article.excerpt}
                        </p>
                      </div>
                    </div>

                    <div className="px-5 pb-5 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenArticle(article)}
                        className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-sm font-semibold text-[#0F1F18] dark:text-white transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <span>Lire la suite</span>
                        <ArrowRight className="w-4 h-4" aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        onClick={() => onToggleSaveArticle(article.id)}
                        aria-label={isSaved ? 'Retirer des favoris' : 'Enregistrer'}
                        className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        {isSaved ? (
                          <BookmarkCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                        ) : (
                          <Bookmark className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Article Reader Modal */}
      {activeArticle && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="article-modal-title"
          onClick={() => onOpenArticle(null)}
        >
          <div
            className="w-full sm:max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 sm:p-8 pb-6 sm:pb-8 space-y-5">
              <div className="flex items-start justify-between gap-4">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {activeArticle.category} · {activeArticle.publishedAt} · Source :{' '}
                  {activeArticle.sourceName}
                </p>
                <button
                  type="button"
                  onClick={() => onOpenArticle(null)}
                  aria-label="Fermer l'article"
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <h2
                id="article-modal-title"
                className="font-display text-2xl sm:text-3xl font-extrabold text-[#0F1F18] dark:text-white leading-tight"
              >
                {activeArticle.title}
              </h2>

              <div className="space-y-4">
                {activeArticle.paragraphs.length > 0 ? (
                  activeArticle.paragraphs.map((para, i) => (
                    <p
                      key={i}
                      className="text-base text-slate-700 dark:text-slate-300 leading-relaxed"
                    >
                      {para}
                    </p>
                  ))
                ) : (
                  <p className="text-base text-slate-700 dark:text-slate-300 leading-relaxed">
                    {activeArticle.excerpt}
                  </p>
                )}
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => onToggleSaveArticle(activeArticle.id)}
                  className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-semibold text-[#0F1F18] dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {savedArticleIds.includes(activeArticle.id) ? (
                    <>
                      <BookmarkCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                      <span>Enregistré dans Mon compte</span>
                    </>
                  ) : (
                    <>
                      <Bookmark className="w-4 h-4" />
                      <span>Enregistrer l’article</span>
                    </>
                  )}
                </button>

                <div className="flex items-center gap-2.5">
                  {activeArticle.url && /^https?:\/\//i.test(activeArticle.url) && (
                    <a
                      href={activeArticle.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-semibold text-[#0F1F18] dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <span>Source originale</span>
                      <ExternalLink className="w-4 h-4" aria-hidden="true" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenArticle(null)}
                    className="min-h-[44px] px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer"
                  >
                    Fermer
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
