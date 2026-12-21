import { expect, newProject, openProject, test } from './helpers'

// 1x1 red PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64')

test('nadir : floutage, logo, aperçu et réglage par défaut', async ({ page, request }) => {
  const pid = await newProject(request, 'Réglages du nadir')
  await openProject(page, 'Réglages du nadir')
  await page.getByRole('button', { name: /Réglages/ }).click()
  const sec = page.locator('.nadir-settings')
  await expect(sec).toContainText('pôle bas')
  await sec.getByLabel('Floutage').check()
  const preview = sec.getByRole('img', { name: /Aperçu/ })
  await expect(preview).toBeVisible()
  await expect.poll(() => preview.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBe(360)
  await sec.getByLabel('Taille (rayon)').fill('30')
  await sec.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(sec).toContainText('Enregistré pour ce projet')
  const s = (await (await request.get(`/api/projects/${pid}`)).json()).settings
  expect([s.nadir_mode, s.nadir_size]).toEqual(['blur', 30])
  // logo: none yet, then uploaded (stored by the server, shown with the preview)
  await sec.getByLabel('Logo', { exact: true }).check()
  await expect(sec).toContainText('Aucun logo')
  await sec.getByTestId('nadir-logo-file').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: PNG })
  await expect(sec.getByRole('img', { name: 'Logo' })).toBeVisible()
  await expect.poll(() => preview.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBe(360)
  await sec.getByRole('button', { name: 'Utiliser pour les nouveaux projets' }).click()
  await expect(sec).toContainText('nouveaux projets enregistré')
  expect((await (await request.get('/api/nadir')).json()).defaults).toEqual({ nadir_mode: 'logo', nadir_size: 30 })
  // back to the initial state for the other tests
  await request.put('/api/nadir/defaults', { data: { nadir_mode: 'none', nadir_size: 25 } })
  await request.delete('/api/nadir/logo')
})
