import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

/**
 * A tiny OpenAI-compatible server that answers like a model would, so the
 * end-to-end test can run the whole apply pipeline offline.
 */
export const LETTER = [
  'Dear Hiring Team,',
  '',
  'I am applying for the Support Engineer role at Acme Robotics. Your ad asks for someone who can help customers solve technical problems in clear language, and that is the work I enjoy most.',
  '',
  'In my current role I answer customer questions by email and chat, write short guides for common problems, and pass detailed bug reports to the engineering team. I also build small web tools in TypeScript and React, which helps me understand what customers see when something breaks.',
  '',
  'I like teams that write things down and improve their help pages after each ticket. I would bring that habit to Acme Robotics, along with patience on difficult calls and a calm way of explaining technical details to people who are not engineers.',
  '',
  'I can start immediately and work remotely. I would be glad to talk about how I could help your customers.',
  '',
  'Kind regards,',
  'Alex Martin'
].join('\n')

/** A letter that passes every check for a CV listing customer support, Zendesk, TypeScript and React. */
export function goodLetter(title: string, company: string, extra = ''): string {
  return [
    'Dear Hiring Team,',
    '',
    `I would like to apply for the ${title} position at ${company}. The ad describes a team that helps customers with technical questions and writes clear answers, which matches how I have worked so far.`,
    '',
    'In my current role I handle customer support by email and chat in English and French. Most days start in Zendesk, where I sort the queue, answer the questions I can solve and send detailed bug reports to the engineers when something is broken. Writing short help articles after a tricky case has cut down repeat questions on my team.',
    '',
    `Outside support work I build small tools in TypeScript and React. That habit helps when a customer describes a problem in vague terms, because I can usually reproduce it and explain what is going on in plain words.${extra}`,
    '',
    `${company} asks for patience, written English and an interest in the product. You will find all of that in my CV, along with examples of calm handling of difficult calls.`,
    '',
    'My start date is flexible and I can begin straight away. A short call to talk about the role would be welcome.',
    '',
    'Kind regards,',
    'Alex Martin'
  ].join('\n')
}

function answer(system: string, prompt: string): string {
  const all = `${system}\n${prompt}`
  if (all.includes('connection test')) return '{"ok": true, "word": "ready"}'
  if (prompt.includes('COPIED TEXT'))
    return JSON.stringify({
      jobs: [
        {
          title: 'Remote support intern',
          company: 'Globex',
          link: 'L1',
          location: 'Paris',
          country: 'FR',
          workMode: 'remote',
          contract: 'internship',
          summary: 'Six-month internship helping customers by email.'
        }
      ]
    })
  if (prompt.includes('Target role:'))
    return '{"score": 82, "fit": "Support work matches.", "gaps": "None", "redFlags": "", "salary": "", "adLanguage": "en"}'
  if (all.includes('"edits"')) return '{"edits": []}'
  if (all.includes('"requirements"'))
    return '{"requirements": ["customer support", "clear writing"], "mustHaves": ["English"], "contactName": "", "companyFacts": [], "adLanguage": "en", "screeningQuestions": []}'
  if (all.includes('"answer"')) return '{"answer": "Yes", "needsUser": false}'
  if (all.includes('"score"')) return '{"score": 70, "summary": "Clear CV.", "items": []}'
  const title = /Title: (.+)/.exec(prompt)?.[1]?.trim()
  const company = /Company: (.+)/.exec(prompt)?.[1]?.trim()
  if (title && company)
    return goodLetter(
      title,
      company,
      company.includes('Initech') ? ' I also run Kubernetes clusters.' : ''
    )
  return LETTER
}

export async function startFakeLlm(): Promise<{ url: string; server: Server }> {
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      res.setHeader('content-type', 'application/json')
      if (req.url?.endsWith('/models')) {
        res.end(JSON.stringify({ object: 'list', data: [{ id: 'fake-model', object: 'model' }] }))
        return
      }
      const json = JSON.parse(body || '{}') as {
        messages?: { role: string; content: string | { text?: string }[] }[]
      }
      const text = (m?: { content: string | { text?: string }[] }): string =>
        !m
          ? ''
          : typeof m.content === 'string'
            ? m.content
            : m.content.map((p) => p.text ?? '').join('')
      const system = text(json.messages?.find((m) => m.role === 'system'))
      const prompt = (json.messages ?? [])
        .filter((m) => m.role === 'user')
        .map(text)
        .join('\n')
      res.end(
        JSON.stringify({
          id: 'chatcmpl-fake',
          object: 'chat.completion',
          created: Math.floor(Date.now() / 1000),
          model: 'fake-model',
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: answer(system, prompt) },
              finish_reason: 'stop'
            }
          ],
          usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 }
        })
      )
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, server }
}
