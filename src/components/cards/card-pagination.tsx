'use client'

import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination"
import { cn } from "@/lib/utils"

interface PaginationProps {
  currentPage: number
  totalPages: number
  onPageChange: (page: number) => void
  className?: string
  'data-testid'?: string
}

// These links act as buttons. `href="#"` resolves to the current URL, so with prefetching enabled
// every search or page change would prefetch the whole list route again.
export function CardPagination({ currentPage, totalPages, onPageChange, className, ...props }: PaginationProps) {
  if (totalPages <= 1) return null

  const getPageNumbers = () => {
    const pages: number[] = []
    let start = Math.max(2, currentPage - 1)
    const end = Math.min(totalPages - 1, start + 2)
    start = Math.max(2, end - 2)
    for (let i = start; i <= end; i++) pages.push(i)
    return pages
  }

  return (
    <Pagination data-testid={props['data-testid']} className={className}>
      <PaginationContent>
        <PaginationItem>
          <PaginationPrevious
            href="#"
            prefetch={false}
            aria-disabled={currentPage === 1}
            tabIndex={currentPage === 1 ? -1 : undefined}
            className={cn(currentPage === 1 && "pointer-events-none opacity-50")}
            onClick={() => {
              if (currentPage <= 1) return
              onPageChange(currentPage - 1)
            }}
          />
        </PaginationItem>
        <PaginationItem>
          <PaginationLink
            href="#"
            prefetch={false}
            isActive={currentPage === 1}
            onClick={() => onPageChange(1)}
          >
            1
          </PaginationLink>
        </PaginationItem>
        {currentPage > 3 && (
          <PaginationItem>
            <PaginationEllipsis />
          </PaginationItem>
        )}
        {getPageNumbers().map(p => (
          <PaginationItem key={p}>
            <PaginationLink
              href="#"
              prefetch={false}
              isActive={p === currentPage}
              onClick={() => onPageChange(p)}
            >
              {p}
            </PaginationLink>
          </PaginationItem>
        ))}
        {currentPage < totalPages - 2 && (
          <PaginationItem>
            <PaginationEllipsis />
          </PaginationItem>
        )}
        <PaginationItem>
          <PaginationLink
            href="#"
            prefetch={false}
            isActive={currentPage === totalPages}
            onClick={() => onPageChange(totalPages)}
          >
            {totalPages}
          </PaginationLink>
        </PaginationItem>
        <PaginationItem>
          <PaginationNext
            href="#"
            prefetch={false}
            aria-disabled={currentPage === totalPages}
            tabIndex={currentPage === totalPages ? -1 : undefined}
            className={cn(currentPage === totalPages && "pointer-events-none opacity-50")}
            onClick={() => {
              if (currentPage >= totalPages) return
              onPageChange(currentPage + 1)
            }}
          />
        </PaginationItem>
      </PaginationContent>
    </Pagination>
  )
}
