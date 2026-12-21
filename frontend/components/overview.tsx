export function Overview() {
  return (
    <div className="flex flex-col items-center justify-center min-h-[40vh] px-4">
      <div className="max-w-lg text-center space-y-4">
        {/* The chat page has its own sr-only <h1>. */}
        <h2 className="text-2xl font-bold">Welcome to LLM Hub</h2>
        <p className="text-muted-foreground">
          Select a model to start chatting or request a new model for your
          specific needs.
        </p>
      </div>
    </div>
  );
}
