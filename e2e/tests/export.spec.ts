import { expect, newProject, openProject, pickOnTimeline, tab, test } from './helpers'

test('export : « Tout cocher » bascule en « Tout décocher » quand tout est coché', async ({ page, request }) => {
  await newProject(request, 'Export coches')
  await openProject(page, 'Export coches')
  await pickOnTimeline(page, 0.2)
  await page.keyboard.press('d')
  for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowRight')
  await page.keyboard.press('f')
  await tab(page, 'Export').click()
  const boxes = page.locator('.export-list input[type="checkbox"]')
  await expect(boxes.first()).toBeChecked()
  const toggle = page.getByRole('button', { name: 'Tout décocher' })
  await expect(toggle).toBeVisible()
  await toggle.click()
  await expect(boxes.first()).not.toBeChecked()
  await expect(page.getByRole('button', { name: 'Tout cocher' })).toBeVisible()
  await page.getByRole('button', { name: 'Tout cocher' }).click()
  await expect(boxes.first()).toBeChecked()
  await expect(page.getByRole('button', { name: 'Tout décocher' })).toBeVisible()
})

test('export : nadir appliqué en mode Copier seulement', async ({ page, request }) => {
  await newProject(request, 'Export nadir', { nadir_size: 20 })
  const pid = (await (await request.get('/api/projects')).json()).find((p: { name: string }) => p.name === 'Export nadir').id
  await request.patch(`/api/projects/${pid}`, { data: { settings: { nadir_mode: 'blur' } } })
  await openProject(page, 'Export nadir')
  await tab(page, 'Export').click()
  const note = page.getByTestId('export-nadir')
  await expect(note).toContainText('Floutage appliqué aux copies')
  await page.locator('fieldset.modes input[type=radio]').nth(1).check() // Déplacer
  await expect(note).toContainText('non appliqué : seulement en mode Copier')
})
