import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}

export const money = (v: unknown): string =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v) || 0)

export const num = (v: unknown): number => Number(v) || 0

export const qtd = (v: unknown): string =>
  new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 }).format(Number(v) || 0)

export const dataBR = (v: unknown): string => {
  if (!v) return '—'
  const d = new Date(String(v))
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString('pt-BR')
}

export const dataHoraBR = (v: unknown): string => {
  if (!v) return '—'
  const d = new Date(String(v))
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('pt-BR')
}

/** Data AAAA-MM-DD no fuso do aparelho (Brasília), não em UTC. */
export function diaLocal(v: unknown = new Date()): string {
  const d = v instanceof Date ? v : new Date(String(v ?? ''))
  if (Number.isNaN(d.getTime())) return ''
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const dia = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${dia}`
}

export const hojeISO = (): string => diaLocal(new Date())

export const uid = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`

/** Normaliza qualquer objeto vindo de localStorage/Supabase antes de renderizar. */
export function texto(v: unknown, max = 200): string {
  return typeof v === 'string' ? v.slice(0, max) : v == null ? '' : String(v).slice(0, max)
}

export function array<T = any>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : []
}

export function seguro<T>(fn: () => T, fallback: T): T {
  try {
    return fn()
  } catch {
    return fallback
  }
}
