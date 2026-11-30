import { expect, newProject, openProject, test } from './helpers'

test('JobBar : tâche sans message → barre d\'activité, jamais « Libellé : » vide', async ({ page, request }) => {
  const pid = await newProject(request, 'JobBar')
  await page.route(new RegExp(`/api/projects/${pid}$`), async (route) => {
    const res = await route.fetch()
    const body = await res.json()
    body.jobs = [{ id: 'j1', kind: 'publish', state: 'running', done: 0, total: 0, message: null, created_at: 1, updated_at: 1 }]
    await route.fulfill({ response: res, json: body })
  })
  await openProject(page, 'JobBar')
  const job = page.locator('.statusbar .job').first()
  await expect(job).toContainText('Publication Panoramax')
  await expect(job).not.toContainText('Publication Panoramax :')
  await expect(job.locator('progress')).toBeVisible()
})
