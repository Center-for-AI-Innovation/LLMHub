// Re-export the single toast store that <Toaster /> renders. This file used to
// hold a second copy of the store, so toasts sent through it never appeared.
export { useToast, toast } from '@/components/ui/use-toast';
