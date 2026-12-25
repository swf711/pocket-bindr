'use client'

import { useState, useCallback, useMemo, useRef, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { type Game, type Language } from '@prisma/client'
import { ListChecks, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { GameSelector } from './game-selector'
import { LanguageTabs } from './language-tabs'
import { CardFilters } from './card-filters'
import { CardGrid } from './card-grid'
import { CardPagination } from './card-pagination'
import { BatchAddBar } from './batch-add-bar'
import { SetGroup, CardWithCollectionStatus } from '@/types/card'
import { useCardSearch } from '@/hooks/use-card-search'
import { useSearchInput } from '@/hooks/use-search-input'
import { mergeSearchParams, type SearchParamUpdates } from '@/lib/merge-search-params'
import { cardPath } from '@/lib/card-url'
import { publishCardNavList } from '@/lib/card-nav-store'
import { MAX_BATCH_CARDS } from '@/lib/binder-limits'
import { resolveOpenTarget } from '@/lib/resolve-open-target'

const DEFAULT_LANGUAGE = 'ZH_TW'
const VALID_LANGUAGES = ['EN', 'JA', 'ZH_TW']

interface CardSearchClientProps {
  initialParams: {
    game?: string
    q?: string
    setId?: string
    page?: string
    language?: string
  }
  /** 靜態卡片頁「在 PocketBindr 開啟」入口帶入的 externalId；用完即從網址移除。 */
  initialOpen?: string
}

export function CardSearchClient({ initialParams, initialOpen }: CardSearchClientProps) {
  const router = useRouter()
  const t = useTranslations('cards')
  const tBatch = useTranslations('cards.batch')

  const [game, setGame] = useState<string | null>(initialParams.game ?? null)
  const [query, setQuery] = useState(initialParams.q ?? '')
  const [setId, setSetId] = useState<string | null>(initialParams.setId ?? null)
  const [page, setPage] = useState(parseInt(initialParams.page ?? '1', 10))
  const [language, setLanguage] = useState(
    initialParams.language && VALID_LANGUAGES.includes(initialParams.language)
      ? initialParams.language
      : DEFAULT_LANGUAGE
  )
  const [groups, setGroups] = useState<SetGroup[]>([])
  const [selectMode, setSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

  const filters = game
    ? { game, language, q: query || undefined, setId: setId ?? undefined, page }
    : { game: '', language, page }

  const { data, isPending, isError, isPlaceholderData } = useCardSearch(filters)

  const cards = useMemo(() => data?.cards ?? [], [data])
  const total = data?.total ?? 0
  const totalPages = data?.totalPages ?? 0

  // 換頁沿用既有「保留舊資料、無縫換頁」手感（keepPreviousData），但切換遊戲／語言／系列／搜尋字
  // 時若同樣悄悄沿用舊列表，畫面會「停住幾秒才突然換一批卡」——因為 isPlaceholderData 為 true 時
  // isPending 恆為 false，原本的 isPending skeleton 判斷完全不會觸發。用 filterKey（不含 page）
  // 比對「畫面上的舊資料是不是屬於目前這組篩選條件」：篩選條件變了才顯示 skeleton，純換頁維持原本
  // 無縫行為不受影響。🔴 追蹤值必須是 state（讀 useState），不能是 ref——render 期間讀
  // ref.current 違反 react-hooks/refs（refs 只能在 render 外讀寫，CI lint 會擋下）。
  const filterKey = `${filters.game}|${filters.language}|${filters.setId ?? ''}|${filters.q ?? ''}`
  const [resolvedFilterKey, setResolvedFilterKey] = useState(filterKey)
  useEffect(() => {
    if (!isPlaceholderData) setResolvedFilterKey(filterKey)
  }, [isPlaceholderData, filterKey])
  const isFilterTransitioning = isPlaceholderData && filterKey !== resolvedFilterKey

  // `open` 入口：網址一律只在第一次使用，用完立刻從網址移除（否則 router.back() 會回到仍帶
  // open 的網址、modal 就永遠關不掉）。用 ref 保證即使 initialOpen 沒變也只處理一次。
  //
  // 🔴 必須用 router.replace（而非 window.history.replaceState 直接改網址列）：後者只改瀏覽器
  // 網址列字串，不會更新 Next App Router 內部的 soft-navigation 快取——該快取仍以「原始（含
  // open）URL」為 key 記錄這個 history entry。之後從自動 push 出的卡片頁按 Escape/上一頁關閉時，
  // router.back() 依內部快取回到的仍是帶 open 的那份，會重新觸發一次 push，modal 因此關不掉
  // （實測到的真實 bug，不是假設風險）。多付出的一次 RSC round-trip只發生在「帶 open 連結進站」
  // 這個一次性入口，可接受。
  const openRef = useRef(initialOpen)
  useEffect(() => {
    if (!initialOpen) return
    const params = new URLSearchParams(window.location.search)
    params.delete('open')
    const query = params.toString()
    router.replace(query ? `/cards?${query}` : '/cards', { scroll: false })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!openRef.current || isPending || isError) return
    const target = resolveOpenTarget(cards, openRef.current, isPlaceholderData)
    if (target) {
      openRef.current = undefined
      router.push(target)
    } else if (!isPlaceholderData) {
      // 真正的搜尋結果（非 placeholder）已回來仍找不到該卡：留在列表、提示一次即可。
      openRef.current = undefined
      toast.error(t('openNotFound'))
    }
  }, [cards, isPending, isError, isPlaceholderData, router, t])

  // 攔截路由的 modal（card-modal-client.tsx）從此 in-memory store 取當前卡 + prev/next，
  // 免在 URL 夾帶 filter context；零 server round-trip 才能維持「點卡立刻出現」的手感。
  useEffect(() => {
    publishCardNavList(cards)
  }, [cards])

  const updateParams = useCallback(
    (updates: SearchParamUpdates) => {
      router.push(`/cards?${mergeSearchParams(window.location.search, updates)}`)
    },
    [router],
  )

  const searchInput = useSearchInput({
    initialValue: query,
    onCommit: (q) => {
      // 卡片 modal 已開（網址是卡片路徑）時不套用：背景列表一換，modal 會找不到當前卡而整頁重載。
      if (window.location.pathname !== '/cards') return false
      // 🔴 不可改用 window.history.replaceState 省下這次 RSC：router 內部仍記著舊參數，modal 內登入
      // 觸發 router.refresh() 時列表會重新掛載並丟失搜尋字，modal 隨即整頁重載（E2E 有專測）。
      router.replace(`/cards?${mergeSearchParams(window.location.search, { q: q || null, page: null })}`, {
        scroll: false,
      })
      setQuery(q)
      setPage(1)
      setSelectedIds(new Set())
    },
  })

  const fetchSets = useCallback(async (g: string, lang: string) => {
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

  // URL に game パラメータがある状態で直接アクセスした場合の初回 sets ロード
  useEffect(() => {
    if (game) fetchSets(game, language)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const handleGameChange = (g: string) => {
    setGame(g)
    searchInput.reset('')
    setQuery('')
    setSetId(null)
    setPage(1)
    setGroups([])
    setSelectedIds(new Set())
    updateParams({ game: g, q: null, setId: null, page: null })
    fetchSets(g, language)
  }

  const handleLanguageChange = (lang: string) => {
    const q = searchInput.flush()
    setLanguage(lang)
    setQuery(q)
    setSetId(null)
    setPage(1)
    setSelectedIds(new Set())
    updateParams({
      language: lang === DEFAULT_LANGUAGE ? null : lang,
      q: q || null,
      setId: null,
      page: null,
    })
    if (game) {
      setGroups([])
      fetchSets(game, lang)
    }
  }

  const handleSetChange = (sid: string | null) => {
    const q = searchInput.flush()
    setQuery(q)
    setSetId(sid)
    setPage(1)
    setSelectedIds(new Set())
    updateParams({ setId: sid, q: q || null, page: null })
  }

  const handlePageChange = (p: number) => {
    setPage(p)
    updateParams({ page: String(p) })
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    window.scrollTo({ top: 0, behavior: prefersReduced ? 'auto' : 'smooth' })
  }

  const handleToggleSelectMode = () => {
    setSelectMode((prev) => !prev)
    setSelectedIds(new Set())
  }

  const handleToggleSelect = (card: CardWithCollectionStatus) => {
    const next = new Set(selectedIds)
    if (next.has(card.id)) {
      next.delete(card.id)
    } else {
      if (next.size >= MAX_BATCH_CARDS) {
        toast.error(tBatch('maxReached', { max: MAX_BATCH_CARDS }))
        return
      }
      next.add(card.id)
    }
    setSelectedIds(next)
    // 取消勾選至歸零視同退出多選模式（回到一般點卡開卡片的狀態）
    if (next.size === 0) setSelectMode(false)
  }

  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">{t('title')}</h1>

      <div className="space-y-6">
        {!game && <GameSelector selected={game} onSelect={handleGameChange} />}

        {game && (
          <>
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
              <div className="flex flex-wrap items-center gap-3">
                <GameSelector selected={game} onSelect={handleGameChange} />
                <LanguageTabs language={language} onLanguageChange={handleLanguageChange} />
              </div>

              <CardFilters
                className="lg:flex-1"
                searchInputProps={searchInput.inputProps}
                groups={groups}
                selectedSetId={setId}
                onSetChange={handleSetChange}
                game={game as Game}
                language={language as Language}
              />
            </div>

            {isPending || isFilterTransitioning ? (
              <CardGrid cards={[]} onCardClick={() => {}} loading />
            ) : isError ? (
              <div className="text-center py-12 text-destructive">
                {t('loadFailed')}
              </div>
            ) : (
              <>
                <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                  <div className="flex items-center justify-between gap-3 md:justify-start">
                    <p data-testid="result-total">
                      {t('resultPrefix')} <span className="md:text-2xl font-bold">{total}</span> {t('resultSuffix')}
                    </p>
                    <Button
                      data-testid="batch-select-mode-toggle"
                      variant={selectMode ? 'secondary' : 'outline'}
                      size="sm"
                      onClick={handleToggleSelectMode}
                      className="shrink-0"
                    >
                      {selectMode ? <X /> : <ListChecks />}
                      {selectMode ? tBatch('cancel') : tBatch('enter')}
                    </Button>
                  </div>
                  <CardPagination
                    data-testid="card-pagination-top"
                    className="md:mx-0 md:w-auto md:justify-end"
                    currentPage={page}
                    totalPages={totalPages}
                    onPageChange={handlePageChange}
                  />
                </div>
                {/* cardHref 兩種模式都傳（維持 <Link>，避免切換多選時整批卡圖重掛/重載）；
                    多選時由 CardItem 內 onClick preventDefault 攔下導航改勾選 */}
                <CardGrid
                  cards={cards}
                  onCardClick={() => {}}
                  cardHref={cardPath}
                  selectable={selectMode}
                  selectedIds={selectedIds}
                  onToggleSelect={handleToggleSelect}
                />
                <CardPagination
                  currentPage={page}
                  totalPages={totalPages}
                  onPageChange={handlePageChange}
                />
                {/* 批次 bar 為 fixed 覆蓋層，留一段等高 spacer 讓最後一排卡片可捲到 bar 上方、不被遮住 */}
                {selectMode && selectedIds.size > 0 && (
                  <div aria-hidden className="h-24" />
                )}
              </>
            )}
          </>
        )}
      </div>

      {selectMode && selectedIds.size > 0 && (
        <BatchAddBar
          selectedIds={Array.from(selectedIds)}
          onSuccess={() => {
            setSelectMode(false)
            setSelectedIds(new Set())
          }}
          onCancel={() => {
            // 取消視同退出多選模式
            setSelectMode(false)
            setSelectedIds(new Set())
          }}
        />
      )}
    </div>
  )
}
