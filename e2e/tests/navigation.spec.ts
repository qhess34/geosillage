import { expect, newProject, openProject, photoNumber, pickOnTimeline, rows, tab, test } from './helpers'

test('ouvrir un projet, barre d\'étapes, navigation au clavier et par la timeline', async ({ page, request }) => {
  await newProject(request, 'Navigation')
  await openProject(page, 'Navigation')
  // the steps are the only tabs (7)
  await expect(page.getByRole('tab')).toHaveCount(7)
  await expect(page.locator('.step', { hasText: 'Import' })).toContainText('photos')

  const n = await pickOnTimeline(page, 0.5)
  expect(n).toBeGreaterThan(1)
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => photoNumber(page)).toBe(n + 1)
  await page.keyboard.press('ArrowLeft')
  await expect.poll(() => photoNumber(page)).toBe(n)
  // the step « Positions et sens » shows the heading and the camera orientation, explained
  await tab(page, 'Positions et sens').click()
  await expect(page.locator('summary', { hasText: /^Sens de déplacement et orientation$/ })).toBeVisible()
  await expect(page.locator('h4', { hasText: 'Cette photo : sens de déplacement' })).toBeVisible()
  await expect(page.locator('h4', { hasText: 'Cette photo : orientation de la caméra' })).toBeVisible()
})

test('aide des raccourcis : ? ouvre, Échap et ? ferment', async ({ page, request }) => {
  await newProject(request, 'Aide')
  await openProject(page, 'Aide')
  await page.keyboard.press('?')
  await expect(page.getByRole('dialog', { name: 'Raccourcis clavier' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Raccourcis clavier' })).toHaveCount(0)
  await page.keyboard.press('?')
  await expect(page.getByRole('dialog', { name: 'Raccourcis clavier' })).toBeVisible()
  await page.keyboard.press('?')
  await expect(page.getByRole('dialog', { name: 'Raccourcis clavier' })).toHaveCount(0)
})

test('langue : passer en anglais dans les réglages, vérifier des libellés, revenir en français', async ({ page, request }) => {
  await newProject(request, 'Langue')
  await openProject(page, 'Langue')
  await page.getByRole('button', { name: /Réglages/ }).click()
  await page.getByLabel('Langue').selectOption('en')
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible()
  await page.getByRole('button', { name: 'Close' }).click()
  await expect(page.locator('.steps .step', { hasText: 'Duplicates and stops' })).toBeVisible()
  await page.keyboard.press('?')
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toContainText('Previous / next photo')
  await page.keyboard.press('Escape')
  // project screen: tabs, empty sequences list, import dialog
  await tab(page, 'Sequences').click()
  await expect(page.getByText('No sequence. Create some from a range or the suggested cut.')).toBeVisible()
  await tab(page, 'Positions and direction').click()
  await expect(page.locator('summary', { hasText: 'Direction of travel and orientation' })).toBeVisible()
  await expect(page.locator('summary', { hasText: 'Whole ride' })).toBeVisible()
  // export tab, map legend and status bar (lot 3)
  await tab(page, 'Export').click()
  await expect(page.getByRole('button', { name: 'Browse…' })).toBeVisible()
  await tab(page, 'Upload').click()
  await expect(page.getByRole('heading', { name: 'Publish on Panoramax' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Legend/ })).toBeVisible()
  await expect(page.locator('.statusbar')).toContainText('Last task: Thumbnails')
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Import photos' })).toBeVisible()
  await page.getByRole('button', { name: 'Cancel' }).click()
  // remembered after a reload; the home page is translated too
  await page.reload()
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toHaveCount(0)
  await expect(page.locator('.steps .step', { hasText: 'Duplicates and stops' })).toBeVisible()
  await page.getByRole('button', { name: /Settings/ }).click()
  await page.getByLabel('Language').selectOption('fr')
  await expect(page.getByRole('dialog', { name: 'Réglages' })).toBeVisible()
  await page.getByRole('button', { name: 'Fermer' }).click()
  await expect(page.locator('.steps .step', { hasText: 'Doublons et arrêts' })).toBeVisible()
})

test('horloge décalée : le Bilan signale l\'écart et l\'export propose de corriger l\'heure', async ({ page, request }) => {
  // the simulated ride has capture times equal to UTC while the place is in UTC+2: a stable −2 h shift
  await newProject(request, 'Horloge')
  await openProject(page, 'Horloge')
  await tab(page, 'Import').click()
  const row = page.locator('.summary tr', { hasText: "Horloge de l'appareil" })
  await expect(row).toContainText('−2 h 00 min 00 s')
  await expect(row).toContainText('+02:00')
  await tab(page, 'Export').click()
  await expect(page.getByLabel(/Corriger l'heure de prise de vue/)).toBeChecked()
})

test('étapes : sous-titres courts sans troncature à 1280 px, détail au survol', async ({ page, request }) => {
  await newProject(request, 'Étapes courtes', { stop_m: 15, stop_min: 3 })
  await openProject(page, 'Étapes courtes')
  await expect(page.locator('.step', { hasText: 'Doublons et arrêts' })).toContainText('arrêts à trier')
  await expect(page.locator('.step', { hasText: 'Positions et sens' })).toBeVisible()
  const cut = await page.locator('.steps .step .sub, .steps .step .lab').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent))
  expect(cut).toEqual([])
})

test('astuces du premier lancement : fermables et mémorisées ; timeline libellée avec « ? » vers l\'aide', async ({ page, request }) => {
  await newProject(request, 'Astuces')
  await openProject(page, 'Astuces')
  const tips = page.getByRole('note', { name: 'Pour bien démarrer' })
  await expect(tips).toContainText('Début (D) commence une sélection')
  await tips.getByRole('button', { name: 'Compris' }).click()
  await expect(tips).toHaveCount(0)
  await page.reload()
  await expect(page.locator('.steps .step').first()).toBeVisible()
  await expect(page.getByRole('note', { name: 'Pour bien démarrer' })).toHaveCount(0)
  await expect(page.locator('.tl-head')).toContainText('Timeline')
  await page.getByRole('button', { name: 'Aide : raccourcis clavier et souris' }).click()
  await expect(page.getByRole('dialog', { name: 'Raccourcis clavier' })).toBeVisible()
})

test('Début / Fin : infobulles explicites ; Bilan : ligne orange des exclues = lien', async ({ page, request }) => {
  const pid = await newProject(request, 'Bilan liens')
  await request.post(`/api/projects/${pid}/photos/exclude`, { data: { start_idx: 0, end_idx: 9 } })
  await openProject(page, 'Bilan liens')
  const bar = page.getByRole('group', { name: 'Découpage en séquences' })
  await expect(bar.getByRole('button', { name: /⏵ Début/ })).toHaveAttribute('title', /commence une sélection/)
  await pickOnTimeline(page, 0.5)
  await bar.getByRole('button', { name: /⏵ Début/ }).click()
  await expect(bar.getByRole('button', { name: /⏹ Fin/ })).toHaveAttribute('title', /coupe la sélection.*nouveau début/)
  await tab(page, 'Import').click()
  const exc = page.locator('label', { hasText: 'Afficher les exclues' }).locator('input')
  await expect(exc).not.toBeChecked()
  await page.locator('.summary tr.warn', { hasText: 'Exclues' }).getByRole('button').click()
  await expect(exc).toBeChecked()
})

test('Lot 2 : barre d’outils en groupes, bandeau Positions, sections Photo repliables, Couper dans Séquences', async ({ page, request }) => {
  // nom unique : un nouvel essai ne retrouve pas le projet de l'essai précédent
  const name = `Lot 2 ${Date.now()}`
  const pid = await newProject(request, name)
  await openProject(page, name)
  for (const g of ['Projet', 'Édition', 'Mode']) await expect(page.getByRole('group', { name: g, exact: true })).toBeVisible()
  // Couper n'est plus dans la barre d'outils
  await expect(page.locator('.toolbar').getByRole('button', { name: /Couper/ })).toHaveCount(0)
  await tab(page, 'Séquences').click()
  await expect(page.getByRole('button', { name: /✂ Couper/ })).toBeVisible()
  // Mode Positions : bascule + bandeau, Échap quitte
  const pos = page.locator('.toolbar').getByRole('button', { name: /Positions/ })
  await pos.click()
  await expect(pos).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.mode-banner')).toContainText('Mode Positions actif')
  await page.keyboard.press('Escape')
  await expect(page.locator('.mode-banner')).toHaveCount(0)
  // Onglet Positions et sens : plus de Début/Fin ; sections repliables, état gardé
  await tab(page, 'Positions et sens').click()
  await pickOnTimeline(page, 0.3)
  await expect(page.locator('.photo-panel').getByRole('button', { name: /⏵ Début/ })).toHaveCount(0)
  const sec = page.locator('details[data-section="position"]')
  await expect(sec).toHaveAttribute('open', '')
  await sec.locator('summary').click()
  await expect(sec).not.toHaveAttribute('open', '')
  // l'événement toggle (écriture de localStorage) est asynchrone : attendre avant le rechargement
  await expect.poll(() => page.evaluate(() => localStorage.getItem('geosillage.photoSection.position'))).toBe('0')
  await page.reload()
  await tab(page, 'Positions et sens').click()
  await expect(page.locator('details[data-section="position"]')).not.toHaveAttribute('open', '')
  void pid
})

test('Lot 3 : un seul endroit « Sens de déplacement et orientation » (toute la sortie en tête, photo dessous)', async ({ page, request }) => {
  await newProject(request, 'Lot 3')
  await openProject(page, 'Lot 3')
  await tab(page, 'Positions et sens').click()
  // without a current photo: the whole-ride settings are reachable
  const travel = page.locator('details[data-section="travel"]')
  await expect(travel).toHaveAttribute('open', '')
  await expect(travel).toContainText('Sélectionnez une photo')
  const ride = page.locator('details[data-section="ride"]')
  await expect(ride).not.toHaveAttribute('open', '')
  await ride.locator('summary').click()
  await ride.locator('.bulk-angle[data-kind="yaw"]').getByLabel('Mode').selectOption('rotate')
  await ride.locator('.bulk-angle[data-kind="yaw"]').getByLabel('Angle (°)').fill('180')
  await ride.locator('.bulk-angle[data-kind="yaw"]').getByRole('button', { name: 'Appliquer' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: /Appliquer à \d+ photo/ }).click()
  // current photo below, same section
  await pickOnTimeline(page, 0.3)
  await expect(travel.locator('h4', { hasText: 'Cette photo : sens de déplacement' })).toBeVisible()
  await expect(travel.locator('h4', { hasText: 'Cette photo : orientation de la caméra' })).toBeVisible()
  await expect(travel).toContainText("caméra à l'envers")
  // no longer in the Bilan nor in Séquences
  await tab(page, 'Import').click()
  await expect(page.locator('.tab-body')).not.toContainText('Tourner de')
  await expect(page.getByRole('combobox', { name: 'Source du cap' })).toHaveCount(0)
  await tab(page, 'Séquences').click()
  await expect(page.locator('.tab-body')).not.toContainText('Tourner de')
})

test('Lot 4 : les onglets sont les étapes ; listes « À corriger » dans l’onglet ; touches 1…7', async ({ page, request }) => {
  await newProject(request, 'Lot 4', { stop_m: 15, stop_min: 3 })
  await openProject(page, 'Lot 4')
  const labels = await page.locator('.steps .step .lab').allInnerTexts()
  expect(labels).toEqual(['Import', 'Synchro', 'Doublons et arrêts', 'Positions et sens', 'Séquences', 'Export', 'Envoi'])
  // state of the step on its tab; no other tab bar in the side panel
  await expect(tab(page, 'Doublons et arrêts')).toContainText('arrêts à trier')
  await expect(page.locator('.side [role="tablist"]')).toHaveCount(0)
  // keys: 3 = Doublons et arrêts (its list), 8 = nothing, 1 = Import (statistics)
  await page.keyboard.press('3')
  await expect(tab(page, 'Doublons et arrêts')).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.tab-body .issues-list')).toContainText('Arrêts')
  await page.keyboard.press('8')
  await expect(tab(page, 'Doublons et arrêts')).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('1')
  await expect(page.locator('table.summary')).toBeVisible()
  // N: the card goes to the tab of the step of the point to check
  await page.keyboard.press('n')
  await expect(page.locator('.tab-body .check-card')).toBeVisible()
  // Export and Envoi are two steps: publication in Envoi
  await tab(page, 'Export').click()
  await expect(page.getByRole('heading', { name: 'Publier sur Panoramax' })).toHaveCount(0)
  await tab(page, 'Envoi').click()
  await expect(page.getByRole('heading', { name: 'Publier sur Panoramax' })).toBeVisible()
  // help lists the tab keys
  await page.keyboard.press('?')
  await expect(page.getByRole('dialog', { name: 'Raccourcis clavier' })).toContainText('Onglets')
})

test('Positions et sens = onglet de la photo courante ; cliquer une photo ne change pas d’étape', async ({ page, request }) => {
  await newProject(request, 'Fusion photo')
  await openProject(page, 'Fusion photo')
  await expect(page.getByRole('tab', { name: 'Photo', exact: true })).toHaveCount(0)
  await tab(page, 'Positions et sens').click()
  await pickOnTimeline(page, 0.4)
  const panel = page.locator('.tab-body')
  // order: header (n / N, exclude), then the sections of the ride and of this photo
  await expect(panel.getByRole('button', { name: /^Exclure/ })).toBeVisible()
  await expect(panel.locator('details[data-section="ride"]')).toBeVisible()
  await expect(panel.locator('details[data-section="travel"]')).toBeVisible()
  await expect(panel.locator('details[data-section="position"]')).toBeVisible()
  const order = await panel.locator('details.photo-section[data-section]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.section))
  expect(order.indexOf('ride')).toBeLessThan(order.indexOf('travel'))
  // from another step, picking a photo stays on that step
  await tab(page, 'Séquences').click()
  await page.locator('canvas.timeline').click({ position: { x: 300, y: 30 } })
  await expect(tab(page, 'Séquences')).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('details[data-section="travel"]')).toHaveCount(0)
  await tab(page, 'Positions et sens').click()
  await expect.poll(() => photoNumber(page)).toBeGreaterThan(0)
})

test('Orientation : « Tourner » désactivé à 0, remise à 0° et « L’avant est ici » sur la seule photo', async ({ page, request }) => {
  const pid = await newProject(request, 'Orientation')
  const yawOf = async (i: number) => {
    const rs = await rows(request, pid)
    return (await (await request.get(`/api/projects/${pid}/photos/${rs[i].id}`)).json()).yaw_offset as number | null
  }
  const mid = Math.floor((await rows(request, pid)).length * 0.3) // inside the range selected below
  await request.post(`/api/projects/${pid}/headings/yaw`, { data: { all: true, yaw: -41.6 } })
  expect(await yawOf(mid)).toBe(-41.6)
  await openProject(page, 'Orientation')
  await tab(page, 'Positions et sens').click()
  // a range of photos: click then shift+click on the timeline
  const cv = page.locator('canvas.timeline')
  const w = (await cv.boundingBox())!.width
  await cv.click({ position: { x: w * 0.2, y: 30 } })
  await cv.click({ position: { x: w * 0.4, y: 30 }, modifiers: ['Shift'] })
  const range = page.locator('section').filter({ hasText: /Plage \d+ → \d+/ }).last()
  // 0° adds nothing: the rotate button is disabled and says so
  const angle = range.getByLabel('Angle de rotation (°)')
  await angle.fill('0')
  await expect(range.getByRole('button', { name: /↻ Tourner/ })).toBeDisabled()
  await angle.fill('10')
  await expect(range.getByRole('button', { name: 'Tourner de 10°' })).toBeEnabled()
  // reset to 0 on the range: confirmation first, nothing written when cancelled
  await range.getByRole('button', { name: 'Remettre à 0°' }).click()
  const dlg = page.getByRole('alertdialog', { name: /Remettre l'orientation à 0°/ })
  await expect(dlg).toContainText('Ctrl+Z')
  await dlg.getByRole('button', { name: 'Annuler' }).click()
  expect(await yawOf(mid)).toBe(-41.6)
  await range.getByRole('button', { name: 'Remettre à 0°' }).click()
  await dlg.getByRole('button', { name: 'Remettre à 0°' }).click()
  await expect.poll(() => yawOf(mid)).toBeNull()
  const rs = await rows(request, pid)
  // photos outside the range keep their value
  expect(await yawOf(rs.length - 1)).toBe(-41.6)
  // Ctrl+Z restores
  await page.keyboard.press('Control+z')
  await expect.poll(() => yawOf(mid)).toBe(-41.6)
  // "Front is here" only touches the photo shown, even with a range selected
  const req = page.waitForRequest((r) => r.url().endsWith('/headings/yaw') && r.method() === 'POST')
  await page.getByRole('button', { name: "L'avant est ici" }).click()
  const body = (await req).postDataJSON()
  expect(body.photo_ids).toHaveLength(1)
  expect(body.start_idx).toBeUndefined()
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
})

test('Réglages en masse : fixer à N° sur la séquence en cours, tourner sur la sélection, Sélection grisée sans plage', async ({ page, request }) => {
  const pid = await newProject(request, 'Masse')
  const photoYaw = async (id: number) => (await (await request.get(`/api/projects/${pid}/photos/${id}`)).json()).yaw_offset as number | null
  const rs = await rows(request, pid)
  await request.post(`/api/projects/${pid}/headings/yaw`, { data: { all: true, yaw: 10 } })
  const half = Math.floor(rs.length / 2)
  for (const [a, b] of [[0, half - 1], [half, rs.length - 1]]) {
    expect((await request.post(`/api/projects/${pid}/sequences`, { data: { start_idx: a, end_idx: b } })).ok()).toBeTruthy()
  }
  const first = (await rows(request, pid)).find((r) => r.sequence_id != null)!
  await openProject(page, 'Masse')
  await tab(page, 'Positions et sens').click()
  const inSeq = (await rows(request, pid)).filter((r) => r.sequence_id === first.sequence_id)
  await pickOnTimeline(page, (inSeq[Math.floor(inSeq.length / 2)].idx + 0.5) / rs.length) // « en cours » = sequence of the photo shown
  await page.locator('details[data-section="ride"] summary').click()
  const orient = page.locator('.bulk-angle[data-kind="yaw"]')
  // no selection: the scope « Sélection » is disabled
  await expect(orient.getByRole('option', { name: 'Sélection' })).toBeDisabled()
  // set to 33° on the current sequence (the one of the photo shown): confirmation with the count and Ctrl+Z
  await orient.getByLabel('Mode').selectOption('set')
  await orient.getByLabel('Angle (°)').fill('33')
  await orient.getByLabel('Portée').selectOption('seq')
  await orient.getByRole('button', { name: 'Appliquer' }).click()
  const dlg = page.getByRole('alertdialog')
  await expect(dlg).toContainText('Ctrl+Z')
  await dlg.getByRole('button', { name: /Appliquer à \d+ photo/ }).click()
  await expect.poll(() => photoYaw(first.id)).toBe(33)
  const other = (await rows(request, pid)).find((r) => r.sequence_id != null && r.sequence_id !== first.sequence_id)
  if (other) expect(await photoYaw(other.id)).toBe(10) // other sequence untouched
  // rotate by 7° on a selection of the timeline
  const cv = page.locator('canvas.timeline')
  const w = (await cv.boundingBox())!.width
  const mid = inSeq[Math.floor(inSeq.length / 2)].idx
  await cv.click({ position: { x: (w * (mid - 3)) / rs.length, y: 30 } })
  await cv.click({ position: { x: (w * (mid + 4)) / rs.length, y: 30 }, modifiers: ['Shift'] })
  await expect(orient.getByRole('option', { name: 'Sélection' })).toBeEnabled()
  await orient.getByLabel('Mode').selectOption('rotate')
  await orient.getByLabel('Angle (°)').fill('7')
  await orient.getByLabel('Portée').selectOption('sel')
  await orient.getByRole('button', { name: 'Appliquer' }).click()
  await dlg.getByRole('button', { name: /Appliquer à \d+ photo/ }).click()
  await expect.poll(() => photoYaw(inSeq[Math.floor(inSeq.length / 2)].id)).toBe(40)
})
