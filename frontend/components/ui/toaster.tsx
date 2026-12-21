"use client"

import { useToast } from "@/components/ui/use-toast"
import {
  Toast,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
} from "@/components/ui/toast"

export function Toaster() {
  const { toasts } = useToast()

  return (
    <ToastProvider duration={8000}>
      {toasts.map(({ id, title, description, action, ...props }) => (
          <Toast
            key={id}
            {...props}
            // Errors stay until dismissed, so screen reader users can reach them.
            duration={
              props.duration ??
              (props.variant === 'destructive' ? Infinity : undefined)
            }
          >
            <div className="grid gap-1">
              {title && <ToastTitle>{title}</ToastTitle>}
              {description && (
                <ToastDescription>{description}</ToastDescription>
              )}
            </div>
            {action}
            <ToastClose />
          </Toast>
        ))}
      <ToastViewport />
    </ToastProvider>
  )
}
