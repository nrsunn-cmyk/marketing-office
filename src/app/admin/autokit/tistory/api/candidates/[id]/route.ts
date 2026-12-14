import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/features/autokit/shared/supabase'
import { checkProgramAccessApi } from '@/features/autokit/shared/access'


export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const access = await checkProgramAccessApi()
  if (!access.allowed) {
    return NextResponse.json({ error: access.error }, { status: access.status })
  }
  const user = access.user
  const { id } = await params

  const supabase = await createAdminClient()
  const { error } = await supabase.from('autokit_tistory_candidates').delete().eq('user_id', user.id).eq('id', id)

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  return NextResponse.json({ success: true })
}
