import { useState } from 'react'
import type { ProjectToolId } from '@/types/projects'
import { ToolIllustration } from './ToolIllustration'

export function ProjectPreview({
  thumbnail,
  tool
}: {
  thumbnail?: string
  tool: ProjectToolId
}): JSX.Element {
  const [failed, setFailed] = useState<string>()
  const localImage = thumbnail && /^(data:image\/|blob:)/i.test(thumbnail) && failed !== thumbnail
  return (
    <span className="dashboard-project-preview">
      {localImage ? (
        <img src={thumbnail} alt="" onError={() => setFailed(thumbnail)} />
      ) : (
        <ToolIllustration route={tool} />
      )}
    </span>
  )
}
