

import { Dataset, Example } from "../common/types";
import WordcloudCard from "./dashboard/WordcloudCard";

export default function DatasetDashboard({ dataset, examples }: { dataset: Dataset, examples: Example[] }) {
  // Wordcloud of words used in example inputs
  const texts = examples.map(example => example.input).filter(Boolean);
  if (!texts.length) {
    return null;
  }
  return (
    <div>
       <WordcloudCard texts={texts} title="Input Words (wordcloud from examples)" />
    </div>
  );
}
