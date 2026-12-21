'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import * as z from 'zod';
import { Button } from '@/components/ui/button';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useState } from 'react';
import { useToast } from '@/hooks/use-toast';

const formSchema = z.object({
  name: z.string().min(2, {
    message: 'Name must be at least 2 characters.',
  }),
  email: z
    .string()
    .email({
      message: 'Please enter a valid UIUC email address.',
    })
    .endsWith('illinois.edu', {
      message: 'Please use your UIUC email address.',
    }),
  department: z.string().min(2, {
    message: 'Please enter your department.',
  }),
  modelType: z.enum(
    ['custom', 'finetuned', 'existing'],
    'Please select a model type.',
  ),
  purpose: z.string().min(50, {
    message:
      'Please provide a detailed description of your use case (minimum 50 characters).',
  }),
  startDate: z.string().min(1, {
    message: 'Please select a start date.',
  }),
  endDate: z.string().min(1, {
    message: 'Please select an end date.',
  }),
  resourceRequirements: z.string().optional(),
});

type FormValues = z.infer<typeof formSchema>;

/** Visual marker; the field itself carries aria-required for screen readers. */
function Required() {
  return (
    <span aria-hidden="true" className="ml-0.5 text-destructive-accessible">
      *
    </span>
  );
}

export function RequestModelForm() {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { toast } = useToast();

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: '',
      email: '',
      department: '',
      modelType: undefined,
      purpose: '',
      startDate: '',
      endDate: '',
      resourceRequirements: '',
    },
  });

  async function onSubmit(values: FormValues) {
    setIsSubmitting(true);
    try {
      const response = await fetch('/api/model-request', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(values),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'Something went wrong');
      }

      toast({
        title: 'Request Submitted',
        description: 'We will review your request and get back to you soon.',
      });
      form.reset();
    } catch (error) {
      toast({
        title: 'Error',
        description:
          error instanceof Error
            ? error.message
            : 'Something went wrong. Please try again.',
        variant: 'destructive',
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit(onSubmit)}
        className="space-y-8"
        noValidate
      >
        <p className="text-sm text-muted-foreground">
          Fields marked <span aria-hidden="true">*</span>
          <span className="sr-only">with an asterisk</span> are required.
        </p>
        <FormField
          control={form.control}
          name="name"
          render={({ field }) => (
            <FormItem>
              <FormLabel>
                Full Name
                <Required />
              </FormLabel>
              <FormControl>
                <Input
                  placeholder="John Doe"
                  autoComplete="name"
                  aria-required="true"
                  {...field}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="email"
          render={({ field }) => (
            <FormItem>
              <FormLabel>
                UIUC Email
                <Required />
              </FormLabel>
              <FormControl>
                <Input
                  type="email"
                  placeholder="netid@illinois.edu"
                  autoComplete="email"
                  aria-required="true"
                  {...field}
                />
              </FormControl>
              <FormDescription>
                Must be an illinois.edu address.
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="department"
          render={({ field }) => (
            <FormItem>
              <FormLabel>
                Department
                <Required />
              </FormLabel>
              <FormControl>
                <Input
                  placeholder="Computer Science"
                  aria-required="true"
                  {...field}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="modelType"
          render={({ field }) => (
            <FormItem>
              <FormLabel>
                Model Type
                <Required />
              </FormLabel>
              <Select onValueChange={field.onChange} defaultValue={field.value}>
                <FormControl>
                  <SelectTrigger aria-required="true">
                    <SelectValue placeholder="Select a model type" />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  <SelectItem value="existing">Existing Model</SelectItem>
                  <SelectItem value="finetuned">Fine-tuned Model</SelectItem>
                  <SelectItem value="custom">Custom Model</SelectItem>
                </SelectContent>
              </Select>
              <FormDescription>
                Choose whether you need an existing model, a fine-tuned version,
                or a custom model.
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="purpose"
          render={({ field }) => (
            <FormItem>
              <FormLabel>
                Purpose & Use Case
                <Required />
              </FormLabel>
              <FormControl>
                <Textarea
                  placeholder="Please describe your intended use case and requirements..."
                  className="min-h-[100px]"
                  aria-required="true"
                  {...field}
                />
              </FormControl>
              <FormDescription>
                At least 50 characters. Provide details about your research or
                application and how you plan to use the model.
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            control={form.control}
            name="startDate"
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  Start Date
                  <Required />
                </FormLabel>
                <FormControl>
                  <Input type="date" aria-required="true" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="endDate"
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  End Date
                  <Required />
                </FormLabel>
                <FormControl>
                  <Input type="date" aria-required="true" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        <FormField
          control={form.control}
          name="resourceRequirements"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Resource Requirements (optional)</FormLabel>
              <FormControl>
                <Textarea
                  placeholder="Specify any computational requirements, storage needs, or other resources..."
                  className="min-h-[100px]"
                  {...field}
                />
              </FormControl>
              <FormDescription>
                Any special computational or storage requirements for your
                model.
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />

        <Button
          type="submit"
          variant="secondary"
          className="w-full"
          disabled={isSubmitting}
        >
          {isSubmitting ? 'Submitting...' : 'Submit Request'}
        </Button>
      </form>
    </Form>
  );
}
