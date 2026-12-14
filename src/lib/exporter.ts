import type { Row } from 'write-excel-file/browser'

export interface ExportColumn<T> {
  header: string
  value: (row: T) => string | number | null | undefined
  width?: number
  type?: 'text' | 'number' | 'money'
}

const safeName = (s: string) => s.replace(/[^A-Za-z0-9 _-]+/g, '').trim().replace(/\s+/g, ' ') || 'report'

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return ''
  let s = String(v)
  // stop spreadsheet formula injection from text typed into the app
  if (/^[=+\-@\t\r]/.test(s) && Number.isNaN(Number(s))) s = "'" + s
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function exportCsv<T>(name: string, rows: T[], cols: ExportColumn<T>[]) {
  const lines = [cols.map((c) => csvCell(c.header)).join(',')]
  for (const r of rows) lines.push(cols.map((c) => csvCell(c.value(r))).join(','))
  const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' })
  download(blob, `${safeName(name)}.csv`)
}

export async function exportExcel<T>(name: string, rows: T[], cols: ExportColumn<T>[], sheet = 'Report') {
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  const data: Row[] = [
    cols.map((c) => ({ value: c.header, fontWeight: 'bold' as const })),
    ...rows.map((r) =>
      cols.map((c) => {
        const v = c.value(r)
        if (v === null || v === undefined || v === '') return null
        if (typeof v === 'number') {
          return c.type === 'money' ? { value: v, type: Number, format: '#,##0.00' } : { value: v, type: Number }
        }
        return { value: String(v), type: String }
      }),
    ),
  ]
  await writeXlsxFile(data, {
    sheet: sheet.slice(0, 31),
    columns: cols.map((c) => ({ width: c.width ?? Math.max(12, c.header.length + 2) })),
    stickyRowsCount: 1,
  }).toFile(`${safeName(name)}.xlsx`)
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
