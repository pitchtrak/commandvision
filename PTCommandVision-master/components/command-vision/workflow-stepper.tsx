import { cn } from '@/lib/utils'

const STEPS = ['Upload', 'Calibrate', 'Process', 'Results'] as const

export function WorkflowStepper({ activeIndex }: { activeIndex: number }) {
  return (
    <ol
      aria-label="Command Vision workflow progress"
      className="flex w-full items-center gap-1.5 sm:gap-2"
    >
      {STEPS.map((step, index) => {
        const isActive = index === activeIndex
        const isComplete = index < activeIndex
        return (
          <li key={step} className="flex flex-1 items-center gap-1.5 sm:gap-2">
            <div className="flex flex-1 flex-col gap-1.5">
              <div
                aria-hidden="true"
                className={cn(
                  'h-1 w-full rounded-full transition-colors',
                  isActive || isComplete ? 'bg-primary' : 'bg-border',
                )}
              />
              <span
                className={cn(
                  'font-mono text-[10px] uppercase tracking-widest sm:text-xs',
                  isActive ? 'text-foreground' : 'text-muted-foreground',
                )}
              >
                {String(index + 1).padStart(2, '0')} {step}
              </span>
            </div>
          </li>
        )
      })}
    </ol>
  )
}
