import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { expect, openProject, ridePath, tab, test, waitJobs } from './helpers'

test('Photos sans aucune balise GPS : avertissement dès l\'ouverture, raison et liste dans l\'onglet Import', async ({ page, request }) => {
  const src = `${dirname(await ridePath(request))}/SansGPS-${Date.now()}`
  mkdirSync(src, { recursive: true })
  for (const n of ['0050', '0051', '0052']) {
    const f = `${src}/GSAC${n}.JPG`
    copyFileSync(`${await ridePath(request)}/100GOPRO/GSAC${n}.JPG`, f)
    execFileSync('exiftool', ['-overwrite_original', '-q', '-gps:all=', f])
  }
  const pid = (await (await request.post('/api/projects', { data: { name: 'SansGPS' } })).json()).id as string
  await request.post(`/api/projects/${pid}/import`, { data: { paths: [src] } })
  await waitJobs(request, pid)

  await openProject(page, 'SansGPS')
  await expect(page.getByTestId('no-gps-banner')).toContainText("Aucune photo n'a de position GPS")
  await tab(page, 'Import').click()
  const box = page.getByTestId('read-issues')
  await expect(box).toContainText('3 photo(s) sans position GPS : le fichier ne contient aucune balise GPS')
  await box.locator('summary', { hasText: 'sans position GPS' }).click()
  await expect(box.getByRole('button', { name: /GSAC0050\.JPG/ })).toBeVisible()
})
