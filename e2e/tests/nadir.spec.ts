import { expect, newProject, openProject, test } from './helpers'

// 1x1 red PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64')

test('nadir : floutage, logo, rotation et aperçu', async ({ page, request }) => {
  const pid = await newProject(request, 'Logo du nadir') // not « Réglages… »: openProject matches a substring
  await openProject(page, 'Logo du nadir')
  await page.getByRole('button', { name: /Réglages/ }).click()
  const sec = page.locator('.nadir-settings')
  await expect(sec).toContainText('pôle bas')
  await sec.getByLabel('Floutage').check()
  const preview = sec.getByRole('img', { name: /Aperçu/ })
  await expect(preview).toBeVisible()
  await expect.poll(() => preview.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBe(360)
  await sec.getByLabel('Taille (rayon)').fill('30')
  await sec.getByRole('button', { name: 'Enregistrer', exact: true }).click()
  await expect(sec).toContainText('Enregistré pour ce projet')
  const settings = async () => (await (await request.get(`/api/projects/${pid}`)).json()).settings
  const s = await settings()
  expect([s.nadir_mode, s.nadir_size]).toEqual(['blur', 30])
  // logo: none yet, then uploaded (stored by the server, shown with the preview)
  await sec.getByLabel('Logo', { exact: true }).check()
  await expect(sec).toContainText('Aucun logo')
  await sec.getByTestId('nadir-logo-file').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: PNG })
  await expect(sec.getByRole('img', { name: 'Logo' })).toBeVisible()
  await sec.getByLabel('Rotation du logo (degrés)').fill('90')
  await expect(preview).toHaveAttribute('src', /rotation=90/)
  await expect.poll(() => preview.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBe(360)
  await sec.getByRole('button', { name: 'Enregistrer', exact: true }).click()
  await expect.poll(async () => (await settings()).nadir_logo_rotation).toBe(90)
})

test('nadir : aperçu de même taille en floutage, zone dessinée et logo', async ({ page, request }) => {
  await newProject(request, 'Taille aperçu nadir')
  await openProject(page, 'Taille aperçu nadir')
  await page.getByRole('button', { name: /Réglages/ }).click()
  const sec = page.locator('.nadir-settings')
  const preview = sec.getByRole('img', { name: /Aperçu/ })
  const size = async () => {
    const b = (await preview.boundingBox())!
    return [Math.round(b.width), Math.round(b.height)]
  }
  await sec.getByLabel('Floutage').check()
  await expect(preview).toBeVisible()
  const blur = await size()
  expect(blur).toEqual([360, 360])
  await sec.getByLabel('Zone dessinée').check()
  await expect(sec.getByTestId('nadir-canvas')).toBeVisible()
  expect(await size()).toEqual(blur)
  await sec.getByLabel('Logo', { exact: true }).check()
  await expect(sec).toContainText('Aucun logo')
  await sec.getByTestId('nadir-logo-file').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: PNG })
  await expect(sec.getByRole('img', { name: 'Logo' })).toBeVisible()
  await expect(preview).toBeVisible()
  expect(await size()).toEqual(blur)
})

test('nadir : enregistrer, choisir, renommer et supprimer un profil', async ({ page, request }) => {
  await newProject(request, 'Profil source')
  await openProject(page, 'Profil source')
  await page.getByRole('button', { name: /Réglages/ }).click()
  const sec = page.locator('.nadir-settings')
  await sec.getByLabel('Floutage').check()
  await sec.getByLabel('Taille (rayon)').fill('40')
  await sec.getByLabel('Nom du profil').fill('<b>Perche</b>')
  await sec.getByRole('button', { name: 'Enregistrer comme nouveau profil' }).click()
  await expect(sec).toContainText('Profil « <b>Perche</b> » enregistré')

  const pid = await newProject(request, 'Profil cible')
  await openProject(page, 'Profil cible')
  await page.getByRole('button', { name: /Réglages/ }).click()
  await sec.getByTestId('nadir-profile').selectOption({ label: '<b>Perche</b>' })
  await expect(sec).toContainText('Profil appliqué')
  await expect(sec.getByLabel('Taille (rayon)')).toHaveValue('40')
  expect((await (await request.get(`/api/projects/${pid}`)).json()).settings.nadir_size).toBe(40)

  await sec.getByLabel('Nom du profil').fill('Casque')
  await sec.getByRole('button', { name: 'Renommer' }).click()
  await expect(sec).toContainText('Profil « Casque » enregistré')
  await sec.getByRole('button', { name: 'Supprimer le profil' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Supprimer le profil' }).click()
  await expect(sec.getByTestId('nadir-profile').locator('option')).toHaveText(['Appliquer un profil…', 'Par défaut'])
})

test('nadir : zone dessinée (pinceau, gomme, polygone), aperçu et enregistrement', async ({ page, request }, info) => {
  const name = `Zone du nadir ${info.retry}` // a retry finds the project of the first attempt
  const pid = await newProject(request, name)
  await openProject(page, name)
  await page.getByRole('button', { name: /Réglages/ }).click()
  const sec = page.locator('.nadir-settings')
  await sec.getByLabel('Floutage').check()
  await sec.getByLabel('Zone dessinée').check()
  const cv = sec.getByTestId('nadir-canvas')
  await expect(cv).toBeVisible()
  await expect(sec).toContainText('75°')
  await cv.scrollIntoViewIfNeeded() // below the fold of the window: the mouse would miss it
  let box = (await cv.boundingBox())!
  const at = (fx: number, fy: number) => ({ x: box.x + box.width * fx, y: box.y + box.height * fy })
  const mask = async () => request.get(`/api/projects/${pid}/nadir/mask`)
  // brush: a stroke near the centre is stored by the server
  await page.mouse.move(at(0.45, 0.5).x, at(0.45, 0.5).y)
  await page.mouse.down()
  await page.mouse.move(at(0.55, 0.5).x, at(0.55, 0.5).y, { steps: 5 })
  await page.mouse.up()
  await expect.poll(async () => (await mask()).status()).toBe(200)
  const preview = sec.getByRole('img', { name: /Aperçu/ })
  await expect.poll(() => preview.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBe(360)
  const refresh = async () => {
    await cv.scrollIntoViewIfNeeded()
    box = (await cv.boundingBox())!
  }
  await refresh()
  // polygon: vertices then double-click
  await sec.getByLabel('Polygone').check()
  for (const [x, y] of [[0.4, 0.4], [0.6, 0.4], [0.6, 0.6]]) await page.mouse.click(at(x, y).x, at(x, y).y)
  await page.mouse.dblclick(at(0.4, 0.6).x, at(0.4, 0.6).y)
  // eraser: wipes the whole zone, the server drops the empty mask
  await sec.getByLabel('Gomme').check()
  await sec.getByLabel('Taille du pinceau').fill('30')
  for (const f of [0.4, 0.5, 0.6]) {
    await refresh()
    await page.mouse.move(at(0.3, f).x, at(0.3, f).y)
    await page.mouse.down()
    await page.mouse.move(at(0.7, f).x, at(0.7, f).y, { steps: 8 })
    await page.mouse.up()
  }
  await expect(sec).toContainText('Zone vide')
  await expect.poll(async () => (await mask()).status()).toBe(404)
  // draw again, save, back to the disc
  await sec.getByLabel('Pinceau', { exact: true }).check()
  await refresh()
  await page.mouse.move(at(0.5, 0.5).x, at(0.5, 0.5).y)
  await page.mouse.down()
  await page.mouse.move(at(0.52, 0.55).x, at(0.52, 0.55).y, { steps: 3 })
  await page.mouse.up()
  await expect.poll(async () => (await mask()).status()).toBe(200)
  await sec.getByRole('button', { name: 'Enregistrer', exact: true }).click()
  await expect(sec).toContainText('Enregistré pour ce projet')
  expect((await (await request.get(`/api/projects/${pid}`)).json()).settings.nadir_shape).toBe('mask')
  await sec.getByRole('button', { name: 'Revenir au disque' }).click()
  await expect(sec.getByTestId('nadir-canvas')).toHaveCount(0)
})

test('nadir : gomme au milieu de la zone, bouton Voir le résultat', async ({ page, request }) => {
  const pid = await newProject(request, 'Trou du nadir')
  await openProject(page, 'Trou du nadir')
  await page.getByRole('button', { name: /Réglages/ }).click()
  const sec = page.locator('.nadir-settings')
  await sec.getByLabel('Floutage').check()
  await sec.getByLabel('Zone dessinée').check()
  await expect(sec).toContainText('floutée à l\'export')
  const cv = sec.getByTestId('nadir-canvas')
  let box = (await cv.boundingBox())!
  const at = (fx: number, fy: number) => ({ x: box.x + box.width * fx, y: box.y + box.height * fy })
  const stroke = async (fx1: number, fy1: number, fx2: number, fy2: number) => {
    await cv.scrollIntoViewIfNeeded() // the whole frame must be inside the window for the mouse
    box = (await cv.boundingBox())!
    await page.mouse.move(at(fx1, fy1).x, at(fx1, fy1).y)
    await page.mouse.down()
    await page.mouse.move(at(fx2, fy2).x, at(fx2, fy2).y, { steps: 6 })
    await page.mouse.up()
  }
  await sec.getByLabel('Taille du pinceau').fill('20')
  await stroke(0.35, 0.5, 0.65, 0.5)
  await expect.poll(async () => (await request.get(`/api/projects/${pid}/nadir/mask`)).status()).toBe(200)
  await sec.getByLabel('Gomme').check()
  await sec.getByLabel('Taille du pinceau').fill('6')
  await stroke(0.5, 0.46, 0.5, 0.54) // a hole in the middle of the zone
  await expect.poll(async () => (await request.get(`/api/projects/${pid}/nadir/mask`)).status()).toBe(200)
  const px = async (fx: number, fy: number) =>
    cv.evaluate((c: HTMLCanvasElement, [x, y]) => Array.from(c.getContext('2d')!.getImageData(Math.round(x * c.width), Math.round(y * c.height), 1, 1).data), [fx, fy])
  expect((await px(0.5, 0.5))[3]).toBe(0) // the hole is clear on the overlay, not filled
  expect((await px(0.4, 0.5))[3]).toBeLessThan(80) // the zone is a light fill, the preview stays readable
  // see the result: the overlay is hidden, then back to editing
  await sec.getByTestId('nadir-result').click()
  await expect(cv).toBeHidden()
  await expect(sec.getByTestId('nadir-result')).toHaveText('Modifier la zone')
  await sec.getByTestId('nadir-result').click()
  await expect(cv).toBeVisible()
  await expect(sec.getByTestId('nadir-result')).toHaveText('Voir le résultat')
})

test('nadir : sommets du polygone déplaçables', async ({ page, request }, info) => {
  const name = `Sommets du polygone ${info.retry}` // a retry finds the project of the first attempt
  const pid = await newProject(request, name)
  await openProject(page, name)
  await page.getByRole('button', { name: /Réglages/ }).click()
  const sec = page.locator('.nadir-settings')
  await sec.getByLabel('Floutage').check()
  await sec.getByLabel('Zone dessinée').check()
  const cv = sec.getByTestId('nadir-canvas')
  await sec.getByLabel('Polygone').check() // the toolbar row changes: measure the canvas after it
  await cv.scrollIntoViewIfNeeded()
  const box = (await cv.boundingBox())!
  const at = (fx: number, fy: number) => ({ x: box.x + box.width * fx, y: box.y + box.height * fy })
  for (const [x, y] of [[0.4, 0.4], [0.6, 0.4], [0.6, 0.6]]) await page.mouse.click(at(x, y).x, at(x, y).y)
  // drag the vertex (0.6, 0.4) to (0.8, 0.4): it moves, no vertex is added
  await page.mouse.move(at(0.6, 0.4).x, at(0.6, 0.4).y)
  await page.mouse.down()
  await page.mouse.move(at(0.8, 0.4).x, at(0.8, 0.4).y, { steps: 5 })
  await page.mouse.up()
  await page.mouse.dblclick(at(0.4, 0.6).x, at(0.4, 0.6).y)
  await expect.poll(async () => (await request.get(`/api/projects/${pid}/nadir/mask`)).status()).toBe(200)
  // the moved corner now reaches (0.7, 0.45), which the first shape (corner at 0.6) did not
  const pixel = (fx: number, fy: number) =>
    page.evaluate(async ([url, x, y]) => {
      const bm = await createImageBitmap(await (await fetch(url)).blob())
      const c = new OffscreenCanvas(bm.width, bm.height)
      const g = c.getContext('2d')!
      g.drawImage(bm, 0, 0)
      return g.getImageData(Math.round(x * bm.width), Math.round(y * bm.height), 1, 1).data[0]
    }, [`/api/projects/${pid}/nadir/mask`, fx, fy] as const)
  expect(await pixel(0.7, 0.45)).toBeGreaterThan(127)
  expect(await pixel(0.5, 0.5)).toBeGreaterThan(127)
})
