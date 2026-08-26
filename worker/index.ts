import { Hono } from 'hono'
import { verifyAccess } from './access'
import type { Env } from './db'
import { createApi } from './routes/api'
import { runTick } from './scheduler'

const app = new Hono<{ Bindings: Env }>()

/**
 * /api/* 一律先過 Cloudflare Access 驗證。
 * 未設定 ACCESS_TEAM_DOMAIN 時 verifyAccess 會直接放行，
 * 因此本機開發（wrangler dev）不受影響。
 */
app.use('/api/*', async (c, next) => {
  const result = await verifyAccess(c.req.raw, c.env)
  if (!result.ok) return c.json({ error: `未授權：${result.reason}` }, 401)
  await next()
})

app.route('/api', createApi())

app.onError((err, c) => {
  console.error('未預期的錯誤', err)
  return c.json({ error: err instanceof Error ? err.message : '伺服器錯誤' }, 500)
})

export default {
  fetch: app.fetch,

  /**
   * Cron 每分鐘觸發。走的是 scheduled handler 而非 HTTP，
   * 因此不會被 Cloudflare Access 攔下。
   */
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      runTick(env)
        .then((result) => {
          if (result.checked > 0) {
            console.log(
              `tick: 檢查 ${result.checked} 組、降價 ${result.drops} 組、推播 ${JSON.stringify(result.pushed)}`,
            )
          }
        })
        .catch((err) => console.error('tick 失敗', err)),
    )
  },
} satisfies ExportedHandler<Env>
