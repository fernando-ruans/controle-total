import { beforeEach, describe, expect, it } from 'vitest'
import { addMonths, currentMonth } from './dates'
import { demoApi } from './demo'

const STORAGE_KEY = 'controle-total-demo-v3'

describe('local demonstration data', () => {
  beforeEach(() => {
    localStorage.clear()
    if (!globalThis.crypto.randomUUID) {
      Object.defineProperty(globalThis.crypto, 'randomUUID', {
        value: () => '00000000-0000-4000-8000-000000000000',
      })
    }
  })

  it('builds a dashboard whose totals match its transactions', async () => {
    const month = currentMonth()
    const dashboard = await demoApi.getDashboard(month)
    const rows = await demoApi.getTransactions(month)
    const income = rows.filter((row) => row.type === 'income').reduce((sum, row) => sum + row.amountCents, 0)
    const expense = rows.filter((row) => row.type === 'expense').reduce((sum, row) => sum + row.amountCents, 0)
    expect(dashboard.summary.incomeCents).toBe(income)
    expect(dashboard.summary.expenseCents).toBe(expense)
    expect(dashboard.summary.balanceCents).toBe(income - expense)
    expect(dashboard.series).toHaveLength(6)
  })

  it('creates an installment plan with an exact total', async () => {
    const before = await demoApi.getTransactions(currentMonth())
    const plan = await demoApi.createInstallments({
      description: 'Teste parcelado',
      totalAmountCents: 10001,
      installments: 3,
      firstDate: `${currentMonth()}-10`,
      categoryId: 'cat-other',
    })
    const months = [currentMonth(), addMonths(currentMonth(), 1), addMonths(currentMonth(), 2)]
    const after = (await Promise.all(months.map((month) => demoApi.getTransactions(month)))).flat()
    const added = after.filter((row) => row.installmentPlanId === plan.id)
    expect(added).toHaveLength(3)
    expect(added.reduce((sum, row) => sum + row.amountCents, 0)).toBe(10001)
    expect((await demoApi.getInstallments()).find((item) => item.id === plan.id)?.installments).toBe(3)
    expect(before.length).toBeGreaterThan(0)
  })

  it('persists a new transaction and updates the status', async () => {
    const created = await demoApi.createTransaction({
      type: 'expense',
      description: 'Teste persistido',
      amountCents: 4321,
      date: `${currentMonth()}-09`,
      categoryId: 'cat-food',
      status: 'pending',
    })
    const rowsAfterCreate = await demoApi.getTransactions(currentMonth())
    expect(rowsAfterCreate.some((row) => row.id === created.id)).toBe(true)
    await demoApi.updateTransaction(created.id, { status: 'paid' })
    const rows = await demoApi.getTransactions(currentMonth())
    expect(rows.find((row) => row.id === created.id)?.status).toBe('paid')
    expect(localStorage.getItem(STORAGE_KEY)).toBeTruthy()
  })

  it('generates recurring bills once per month', async () => {
    const month = currentMonth()
    await demoApi.createRule({
      type: 'expense',
      description: 'Assinatura de teste',
      amountCents: 1990,
      categoryId: 'cat-subscriptions',
      dayOfMonth: 18,
      startMonth: month,
    })
    const first = await demoApi.ensureMonth(month)
    const second = await demoApi.ensureMonth(month)
    const rows = await demoApi.getTransactions(month)
    expect(first.created).toBe(1)
    expect(second.created).toBe(0)
    expect(rows.filter((row) => row.description === 'Assinatura de teste')).toHaveLength(1)
  })

  it('builds yearly and all-time panoramas', async () => {
    const year = Number(currentMonth().slice(0, 4))
    const yearly = await demoApi.getOverview(year)
    expect(yearly.scope).toBe('year')
    expect(yearly.months).toHaveLength(12)
    expect(yearly.series).toHaveLength(12)
    expect(yearly.summary.incomeCents).toBeGreaterThan(0)
    const all = await demoApi.getOverview('all')
    expect(all.scope).toBe('all')
    expect(all.series.length).toBeGreaterThan(0)
    expect(all.availableYears).toContain(year)
  })
})
