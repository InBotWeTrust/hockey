export default function Cup(props: {
  close: () => void;
  onFinish?: (levels: number[], ball: number | null) => void;
  onProgress?: (levels: number[]) => void;
}): JSX.Element;
