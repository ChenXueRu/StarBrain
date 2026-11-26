import { Hono } from 'hono'
import { universeStore } from '../universes/store.js'

// 匯入的宇宙：只提供讀取
export function universesRoutes(dir: string | undefined) {
  const app = new Hono()
  const store = universeStore(dir)

  app.get('/', (c) => c.json(store.list()))
  app.get('/:id', (c) => c.json(store.get(c.req.param('id'))))
  app.get('/:id/cards/:cardId', (c) => c.json(store.card(c.req.param('id'), c.req.param('cardId'))))

  return app
}
