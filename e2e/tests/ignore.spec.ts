import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { expect, newProject, openProject, ridePath, tab, test, waitJobs } from './helpers'

const STOPS = { stop_m: 15, stop_min: 3 }

test('ignorer une alerte, la retrouver, ne plus l\'ignorer, Ctrl+Z', async ({ page, request }) => {
  await newProject(request, 'Ignorer arrêts', STOPS)
  await openProject(page, 'Ignorer arrêts')
  const step = tab(page, 'Doublons et arrêts')
  await expect(step).toContainText('arrêts à trier')
  await step.click()
  const panel = page.locator('.tab-body').getByRole('region', { name: /À corriger : Doublons et arrêts/ })
  const items = panel.locator('.issue-item')
  const n = await items.count()
  expect(n).toBeGreaterThan(1)
  // ignore one: the counters drop, the alert is found again with « Afficher les ignorées »
  await panel.getByRole('button', { name: 'Ignorer', exact: true }).first().click()
  await expect(page.locator('.toast')).toContainText('1 alerte(s) ignorée(s)')
  await expect(items).toHaveCount(n - 1)
  await panel.getByLabel(/Afficher les ignorées \(1\)/).check()
  await expect(items).toHaveCount(n)
  await expect(panel.locator('li.ignored')).toHaveCount(1)
  // stop ignoring it
  await panel.locator('li.ignored').getByRole('button', { name: 'Ne plus ignorer' }).click()
  await expect(panel.locator('li.ignored')).toHaveCount(0)
  // Ctrl+Z brings the ignore back (« Ne plus ignorer » is undone)
  await page.keyboard.press('Control+z')
  await expect(panel.locator('li.ignored')).toHaveCount(1)
  // all of the type, confirmed
  page.once('dialog', (d) => d.accept())
  await panel.getByRole('button', { name: /Ignorer toutes/ }).click()
  await expect(panel.locator('.issues-group')).toHaveCount(1) // only ignored ones left, shown
  await expect(panel.locator('li.ignored')).toHaveCount(n)
  await expect(step).not.toContainText('arrêts à trier')
  // the Bilan counts them
  await tab(page, 'Import').click()
  await expect(page.locator('.tab-body')).toContainText(`${n} ignorée(s)`)
  await page.keyboard.press('Control+z')
  await expect(page.locator('.tab-body')).toContainText('1 ignorée(s)')
})

test('compteur « Afficher les ignorées » à jour après Ne plus ignorer, Ctrl+Z et Rétablir', async ({ page, request }) => {
  await newProject(request, 'Compteur ignorées', STOPS)
  await openProject(page, 'Compteur ignorées')
  await tab(page, 'Doublons et arrêts').click()
  const panel = page.locator('.tab-body').getByRole('region', { name: /À corriger : Doublons et arrêts/ })
  const btn = panel.getByRole('button', { name: 'Ignorer', exact: true })
  await btn.first().click()
  await expect(panel.getByLabel(/Afficher les ignorées \(1\)/)).toBeVisible()
  await btn.first().click()
  await expect(panel.getByLabel(/Afficher les ignorées \(2\)/)).toBeVisible()
  await panel.getByLabel(/Afficher les ignorées/).check()
  await panel.locator('li.ignored').first().getByRole('button', { name: 'Ne plus ignorer' }).click()
  await expect(panel.getByLabel(/Afficher les ignorées \(1\)/)).toBeVisible()
  await page.keyboard.press('Control+z')
  await expect(panel.getByLabel(/Afficher les ignorées \(2\)/)).toBeVisible()
  await page.keyboard.press('Control+Shift+z')
  await expect(panel.getByLabel(/Afficher les ignorées \(1\)/)).toBeVisible()
  await panel.locator('li.ignored').first().getByRole('button', { name: 'Ne plus ignorer' }).click()
  await expect(panel.getByLabel(/Afficher les ignorées/)).toHaveCount(0)
})

test('compteur des ignorées : alertes de cap (Ne plus ignorer, Ctrl+Z)', async ({ page, request }) => {
  const pid = await newProject(request, 'Compteur caps', STOPS)
  for (const [a, b] of [[2, 4], [12, 14]])
    expect((await request.post(`/api/projects/${pid}/headings/range`, { data: { start_idx: a, end_idx: b, mode: 'offset', value: 90 } })).ok()).toBeTruthy()
  await openProject(page, 'Compteur caps')
  await tab(page, 'Positions et sens').click()
  const panel = page.locator('.tab-body').getByRole('region', { name: /À corriger : Positions et sens/ })
  const count = (n: number) => expect(panel.getByLabel(new RegExp(`Afficher les ignorées \\(${n}\\)`))).toBeVisible()
  await panel.getByRole('button', { name: 'Ignorer', exact: true }).first().click()
  await count(1)
  await panel.getByRole('button', { name: 'Ignorer', exact: true }).first().click()
  await count(2)
  await panel.getByLabel(/Afficher les ignorées/).check()
  await panel.locator('li.ignored').first().getByRole('button', { name: 'Ne plus ignorer' }).click()
  await count(1)
  await page.keyboard.press('Control+z')
  await count(2)
  await page.keyboard.press('Control+Shift+z')
  await count(1)
})

test('photos sans position : non ignorable ; métadonnées non lues : masquables', async ({ page, request }) => {
  const src = `${dirname(await ridePath(request))}/SansGPS2-${Date.now()}`
  mkdirSync(src, { recursive: true })
  for (const k of ['0050', '0051', '0052']) {
    const f = `${src}/GSAC${k}.JPG`
    copyFileSync(`${await ridePath(request)}/100GOPRO/GSAC${k}.JPG`, f)
    execFileSync('exiftool', ['-overwrite_original', '-q', '-gps:all=', f])
  }
  const pid = (await (await request.post('/api/projects', { data: { name: 'Ignorer sans position' } })).json()).id as string
  await request.post(`/api/projects/${pid}/import`, { data: { paths: [src] } })
  await waitJobs(request, pid)
  await openProject(page, 'Ignorer sans position')
  await tab(page, 'Positions et sens').click()
  const group = page.locator('.issues-group').filter({ hasText: 'Panoramax refuse une photo sans position' })
  await expect(group).toBeVisible()
  await expect(group.getByRole('button', { name: 'Ignorer', exact: true })).toHaveCount(0)
  // Bilan: the reading message can be hidden, then shown again
  await tab(page, 'Import').click()
  const box = page.getByTestId('read-issues')
  await expect(box).toContainText('sans position GPS')
  await box.locator('summary').first().click()
  await box.getByRole('button', { name: 'Masquer' }).first().click()
  await expect(page.locator('.tab-body')).not.toContainText('3 photo(s) sans position GPS')
  await expect(page.locator('.tab-body')).toContainText('1 ignorée(s)')
  await page.locator('.tab-body').getByLabel('Afficher les ignorées').check()
  await expect(page.locator('.tab-body')).toContainText('3 photo(s) sans position GPS')
  await page.getByTestId('read-issues').locator('summary', { hasText: 'sans position GPS' }).click()
  await expect(page.getByTestId('read-issues').getByRole('button', { name: 'Ne plus masquer' })).toBeVisible()
})
