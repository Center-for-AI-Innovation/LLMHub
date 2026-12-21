'use client';

import { Button } from '@/components/ui/button';
import { toast } from '@/lib/toast';

export function RequestModelDialog() {

  function handleRequestClick() {
    toast.info('Coming soon', {
      description: 'Requesting new model deployments will be available soon.',
    });
  }

  return (
    <Button
      size="lg"
      variant="secondary"
      onClick={handleRequestClick}
    >
      Request New Model
    </Button>
  );
}
