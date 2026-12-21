// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { afterEach, describe, expect, it } from 'vitest';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';

function TestForm({
  withDescription,
  error,
}: {
  withDescription: boolean;
  error?: string;
}) {
  const form = useForm<{ email: string }>({ defaultValues: { email: '' } });
  useEffect(() => {
    if (error) form.setError('email', { message: error });
  }, [error, form]);
  return (
    <Form {...form}>
      <FormField
        control={form.control}
        name="email"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Email</FormLabel>
            <FormControl>
              <input {...field} />
            </FormControl>
            {withDescription && (
              <FormDescription>Must be an @illinois.edu address</FormDescription>
            )}
            <FormMessage />
          </FormItem>
        )}
      />
    </Form>
  );
}

function idsDescribing(input: HTMLElement) {
  return (input.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);
}

describe('Form primitives', () => {
  afterEach(cleanup);

  it('does not point aria-describedby at a description that is not rendered', () => {
    render(<TestForm withDescription={false} />);
    const input = screen.getByLabelText('Email');
    expect(input.hasAttribute('aria-describedby')).toBe(false);
  });

  it('points aria-describedby at the description when it is rendered', () => {
    render(<TestForm withDescription />);
    const input = screen.getByLabelText('Email');
    const ids = idsDescribing(input);
    expect(ids).toHaveLength(1);
    expect(document.getElementById(ids[0])?.textContent).toBe(
      'Must be an @illinois.edu address',
    );
  });

  it('adds the error message, announced as an alert', async () => {
    render(<TestForm withDescription error="Email is required" />);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Email is required');
    const input = screen.getByLabelText('Email');
    expect(idsDescribing(input)).toContain(alert.id);
    for (const id of idsDescribing(input)) {
      expect(document.getElementById(id)).not.toBeNull();
    }
  });
});
