import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

// npm run dev에서 api 폴더의 서버 함수를 실행한다. 배포하면 Vercel이 같은 파일을 실행한다.
function devApi(): Plugin {
  const routes = [
    { path: '/api/analyze', module: '/api/analyze.ts' },
    { path: '/api/ask', module: '/api/ask.ts' },
  ]

  return {
    name: 'dev-api',
    configureServer(server) {
      Object.assign(process.env, loadEnv(server.config.mode, process.cwd(), ''))
      for (const route of routes) {
        server.middlewares.use(route.path, async (req, res) => {
          try {
            const chunks: Uint8Array[] = []
            for await (const chunk of req) chunks.push(chunk)
            const { POST } = await server.ssrLoadModule(route.module)
            const response: Response = await POST(
              new Request(`http://localhost${route.path}`, {
                method: 'POST',
                body: Buffer.concat(chunks),
              }),
            )
            res.statusCode = response.status
            res.setHeader('content-type', 'application/json')
            res.end(await response.text())
          } catch (error) {
            console.error(error)
            res.statusCode = 502
            res.end(JSON.stringify({ error: 'failed' }))
          }
        })
      }
    },
  }
}

export default defineConfig({ plugins: [react(), tailwindcss(), devApi()] })
