import { ModelCard } from './model-card';

const ModelGrid = ({ modelIds }: { modelIds: string[] }) => {
  return (
    // role="list" keeps list semantics in Safari, which drops them for unstyled lists.
    // eslint-disable-next-line jsx-a11y/no-redundant-roles
    <ul
      role="list"
      className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
    >
      {modelIds.map((modelId) => (
        <li key={modelId} className="min-w-0">
          <ModelCard modelId={modelId} />
        </li>
      ))}
    </ul>
  );
};

export { ModelGrid };
