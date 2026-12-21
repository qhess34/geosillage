import { Page } from '@playwright/test'
import { expect, newProject, openProject, rows, test, waitJobs } from './helpers'

async function openImport(page: Page, name: string) {
  await page.goto('/')
  await page.locator('.project-name', { hasText: name }).click()
  await page.getByRole('button', { name: 'Importer', exact: true }).click()
  return page.getByRole('dialog', { name: 'Importer des photos' })
}

test('import : arborescence, dossier coché, photo décochée, tout cocher / décocher', async ({ page, request }) => {
  await request.post('/api/projects', { data: { name: 'Import arbre' } })
  const dlg = await openImport(page, 'Import arbre')
  const total = dlg.getByRole('status')
  await expect(total).toContainText('0 photo')
  const sortie = dlg.getByRole('checkbox', { name: 'Sortie_test', exact: true })
  const g100 = dlg.getByRole('checkbox', { name: '100GOPRO', exact: true })
  await dlg.getByRole('button', { name: 'Déplier Sortie_test' }).click()
  await dlg.getByRole('button', { name: 'Déplier 100GOPRO' }).click()
  await expect(dlg.locator('.tree-file').first()).toContainText('.JPG')
  await g100.check() // a folder = all its photos
  await expect(total).toHaveText(/^[1-9]\d* photos/)
  const n = Number((await total.innerText()).match(/\d+/)![0])
  expect(n).toBeGreaterThan(10)
  await dlg.locator('.tree-file input').first().uncheck() // one photo less: the folder is partial
  await expect(total).toContainText(`${n - 1} photos`)
  expect(await g100.evaluate((e: HTMLInputElement) => e.indeterminate)).toBe(true)
  await dlg.locator('.tree-file input').first().check()
  await expect(total).toContainText(`${n} photos`)
  expect(await g100.evaluate((e: HTMLInputElement) => e.indeterminate)).toBe(false)
  // « Tout cocher » then « Tout décocher » (the same button)
  await dlg.getByRole('button', { name: 'Tout cocher' }).click()
  await expect(sortie).toBeChecked()
  await expect(dlg.getByRole('button', { name: 'Importer', exact: false }).last()).toContainText(/Importer \d+ photos/)
  await dlg.getByRole('button', { name: 'Tout décocher' }).click()
  await expect(total).toContainText('0 photo')
})

test('import : photos isolées de plusieurs dossiers', async ({ page, request }) => {
  const pid = (await (await request.post('/api/projects', { data: { name: 'Import multi' } })).json()).id as string
  const dlg = await openImport(page, 'Import multi')
  await dlg.getByRole('button', { name: 'Déplier Sortie_test' }).click()
  for (const d of ['100GOPRO', '101GOPRO']) {
    await dlg.getByRole('button', { name: `Déplier ${d}` }).click()
  }
  const files = dlg.locator('.tree-file input')
  await files.first().check() // first photo of 100GOPRO
  await files.last().check() // last one of 101GOPRO
  await expect(dlg.getByRole('status')).toContainText('2 photos')
  await dlg.getByRole('button', { name: 'Importer 2 photos' }).click()
  await expect(dlg).toBeHidden()
  await waitJobs(request, pid)
  expect((await rows(request, pid)).length).toBe(2)
})
