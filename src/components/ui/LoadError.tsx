import { RotateCw, TriangleAlert } from 'lucide-react'
import { Button } from './Button'
import { Card } from './Card'

interface LoadErrorProps {
  title: string
  description: string
  onRetry: () => void
}

// Dati non caricati: da mostrare al posto dei valori, mai insieme a degli zeri
// che sembrerebbero reali
export function LoadError({ title, description, onRetry }: LoadErrorProps) {
  return (
    <Card role="alert" className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4">
      <TriangleAlert size={22} className="shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
      <div className="flex-1 min-w-0">
        <p className="font-medium text-zinc-900 dark:text-white">{title}</p>
        <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-0.5">{description}</p>
      </div>
      <Button variant="secondary" onClick={onRetry} className="self-start sm:self-auto">
        <RotateCw size={15} aria-hidden="true" /> Riprova
      </Button>
    </Card>
  )
}
