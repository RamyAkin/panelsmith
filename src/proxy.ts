import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { checkLocalRequest } from './server/origin'

export function proxy(req: NextRequest) {
  return checkLocalRequest(req) ?? NextResponse.next()
}

export const config = { matcher: '/api/:path*' }
