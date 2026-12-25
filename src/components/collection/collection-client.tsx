'use client'

import { useState, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { CardStatus } from '@prisma/client'
import { CardGrid } from '@/components/cards/card-grid'
import { CardPagination } from '@/components/cards/card-pagination'
import { CardDetailDrawer } from '@/components/cards/card-detail-drawer'
import { CollectionFilters } from './collection-filters'
import { useCollectionList } from '@/hooks/use-collection-list'
import { useSearchInput } from '@/hooks/use-search-input'
import { mergeSearchParams, type SearchParamUpdates } from '@/lib/merge-search-params'
import { useAddToBinder } from '@/hooks/use-add-to-binder'
import { useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '@/lib/query-keys'
import { SetGroup } from '@/types/card'

interface CollectionClientProps {
  initialParams: {
    status?: string
    game?: string
    language?: string
    setId?: string
    q?: string
    page?: string
  }
}

function parseStatus(v?: string): 'all' | 'owned' | 'wanted' {
  if (v === 'owned' || v === 'wanted') return v
  return 'all'
}

export function CollectionClient({ initialParams }: CollectionClientProps) {
  const router = useRouter()
  const qc = useQueryClient()
  const t = useTranslations('collection')

  const [status, setStatus] = useState<'all' | 'owned' | 'wanted'>(parseStatus(initialParams.status))
  const [game, setGame] = useState(initialParams.game ?? '')
  const [language, setLanguage] = useState(initialParams.language ?? '')
  const [setId, setSetId] = useState<string | null>(initialParams.setId ?? null)
  const [query, setQuery] = useState(initialParams.q ?? '')
  const [page, setPage] = useState(parseInt(initialParams.page ?? '1', 10))
  const [groups, setGroups] = useState<SetGroup[]>([])
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null)

  const filters = {
    ...(status !== 'all' ? { status } : {}),
    ...(game ? { game } : {}),
    ...(language ? { language } : {}),
    ...(setId ? { setId } : {}),
    ...(query ? { q: query } : {}),
    page,
  }

  const { data, isPending, isError } = useCollectionList(filters)
  const addToBinder = useAddToBinder()

  const cards = data?.cards ?? []
  const total = data?.total ?? 0
  const totalPages = data?.totalPages ?? 0
  const selectedCard = selectedIndex !== null ? cards[selectedIndex] ?? null : null

  const updateParams = useCallback(
    (updates: SearchParamUpdates) => {
      router.push(`/collection?${mergeSearchParams(window.location.search, updates)}`)
    },
    [router],
  )

  const searchInput = useSearchInput({
    initialValue: query,
    onCommit: (q) => {
      const params = mergeSearchParams(window.location.search, { q: q || null, page: null })
      router.replace(`/collection?${params}`, { scroll: false })
      setQuery(q)
      setPage(1)
    },
  })

  // 切換其他篩選時一併套用尚未送出的搜尋字，否則計時器稍後會再多發一次請求
  const applyPendingQuery = () => {
    const q = searchInput.flush()
    setQuery(q)
    return q || null
  }

  const fetchSets = useCallback(async (g: string, lang: string) => {
    if (!g || !lang) return
    try {
      const res = await fetch(`/api/sets?game=${g}&language=${lang}`)
      if (res.ok) {
        const data = await res.json()
        setGroups(data.groups ?? [])
      }
    } catch {
      /* ignore */
    }
  }, [])

  const handleStatusChange = (s: 'all' | 'owned' | 'wanted') => {
    const q = applyPendingQuery()
    setStatus(s)
    setPage(1)
    updateParams({ status: s === 'all' ? null : s, q, page: null })
  }

  const handleGameChange = (g: string) => {
    const q = applyPendingQuery()
    setGame(g)
    setSetId(null)
    setPage(1)
    setGroups([])
    updateParams({ game: g || null, setId: null, q, page: null })
    if (g && language) fetchSets(g, language)
  }

  const handleLanguageChange = (lang: string) => {
    const q = applyPendingQuery()
    setLanguage(lang)
    setSetId(null)
    setPage(1)
    setGroups([])
    updateParams({ language: lang || null, setId: null, q, page: null })
    if (game && lang) fetchSets(game, lang)
  }

  const handleSetChange = (sid: string | null) => {
    const q = applyPendingQuery()
    setSetId(sid)
    setPage(1)
    updateParams({ setId: sid, q, page: null })
  }

  const handlePageChange = (p: number) => {
    setPage(p)
    updateParams({ page: String(p) })
  }

  const handleAddToBinder = async (binderId: string, cardStatus: CardStatus, quantity: number) => {
    if (!selectedCard) return
    await addToBinder.mutateAsync({ card: selectedCard, binderId, status: cardStatus, quantity })
  }

  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">{t('title')}</h1>

      <div className="space-y-6">
        <CollectionFilters
          status={status}
          onStatusChange={handleStatusChange}
          game={game}
          onGameChange={handleGameChange}
          language={language}
          onLanguageChange={handleLanguageChange}
          groups={groups}
          selectedSetId={setId}
          onSetChange={handleSetChange}
          searchInputProps={searchInput.inputProps}
        />

        {isPending ? (
          <CardGrid cards={[]} onCardClick={() => {}} loading />
        ) : isError ? (
          <div className="text-center py-12 text-destructive">
            {t('loadFailed')}
          </div>
        ) : cards.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground" data-testid="collection-empty">
            {total === 0 ? t('emptyNoCollection') : t('emptyNoMatch')}
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <p data-testid="collection-total" className="text-center">
                {t('totalPrefix')} <span className="md:text-2xl font-bold">{total}</span> {t('totalSuffix')}
              </p>
              <CardPagination
                data-testid="collection-pagination-top"
                className="md:mx-0 md:w-auto md:justify-end"
                currentPage={page}
                totalPages={totalPages}
                onPageChange={handlePageChange}
              />
            </div>
            <CardGrid
              cards={cards}
              onCardClick={card => setSelectedIndex(cards.indexOf(card))}
            />
            <CardPagination
              currentPage={page}
              totalPages={totalPages}
              onPageChange={handlePageChange}
            />
          </>
        )}
      </div>

      <CardDetailDrawer
        card={selectedCard}
        open={!!selectedCard}
        onClose={() => setSelectedIndex(null)}
        onAddToBinder={handleAddToBinder}
        onLoginSuccess={() => {
          qc.invalidateQueries({ queryKey: ['collection', 'list'] })
          qc.invalidateQueries({ queryKey: queryKeys.cards.all })
        }}
        cards={cards}
        currentIndex={selectedIndex ?? 0}
        onNavigate={setSelectedIndex}
      />
    </div>
  )
}
