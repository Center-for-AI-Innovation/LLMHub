import type { Metadata } from 'next';
import { RequestModelForm } from '@/app/(home)/page-content/request-model-form';
import { Navbar } from '@/components/navbar';

export const metadata: Metadata = {
  title: 'Request a Model',
  description:
    'Request a custom language model deployment for your research or application.',
};

export default function RequestModelPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />
      <main
        id="main-content"
        tabIndex={-1}
        className="container mx-auto flex max-w-2xl flex-1 flex-col px-4 py-16 focus:outline-none"
      >
        <div className="mb-8">
          <h1 className="text-3xl font-bold tracking-tighter sm:text-4xl md:text-5xl">
            Request a Model
          </h1>
          <p className="mt-4 text-lg text-muted-foreground">
            Fill out the form below to request a custom model deployment.
            We&apos;ll review your request and get back to you within 2 business
            days.
          </p>
        </div>
        <RequestModelForm />
      </main>
    </div>
  );
}
