import { Editor } from '../../_components/Editor'

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  return <Editor id={(await params).id} />
}
