import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OnboardingRequired, OnboardingRequiredResponse } from '../api/onboarding.js';
import type * as OnboardingApi from '../api/onboarding.js';
import { completeOnboarding, recordStepView } from '../api/onboarding.js';
import { OnboardingFlow, StartupSplash } from './OnboardingFlow.js';

vi.mock('./TutorialShotStep.js', () => ({
  TutorialShotStep: ({
    onGoalConfirmed,
    onContinue,
  }: {
    goalConfirmed: boolean;
    onGoalConfirmed: () => void;
    onContinue: () => void;
  }) => {
    return (
      <div data-testid="tutorial-step">
        <button type="button" onClick={onGoalConfirmed}>
          Confirm goal
        </button>
        <button type="button" onClick={onContinue}>
          Tutorial Next
        </button>
      </div>
    );
  },
}));

vi.mock('./BeginnerStoryFlow.js', () => ({
  BeginnerStoryFlow: ({
    unlockGoalsRequired,
    onCompleted,
    completing,
    completionError,
    onRetry,
  }: {
    unlockGoalsRequired: number;
    onCompleted: () => void;
    completing?: boolean;
    completionError?: string;
    onRetry?: () => void;
  }) => (
    <section aria-label="Кинематографичный онбординг">
      <span>Порог: {unlockGoalsRequired}</span>
      <button type="button" onClick={onCompleted} disabled={completing}>Завершить историю</button>
      {completionError ? (
        <div role="alert">
          <span>{completionError}</span>
          <button type="button" onClick={onRetry}>Повторить историю</button>
        </div>
      ) : null}
    </section>
  ),
}));

const onboardingCss = readFileSync(resolve(process.cwd(), 'src/onboarding/onboarding.css'), 'utf8');
const staticStartupHtml = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

vi.mock('../api/onboarding.js', async (importOriginal) => ({
  ...(await importOriginal<typeof OnboardingApi>()),
  recordStepView: vi.fn(),
  completeOnboarding: vi.fn(),
}));

const required: OnboardingRequired = {
  chain: 'amateur',
  versionId: 'version-1',
  steps: [
    {
      id: 'step-1',
      position: 1,
      kind: 'informational',
      title: 'Первый шаг',
      description: 'Описание 1',
      ctaLabel: 'Далее',
      imageUrl: '/one.webp',
    },
    {
      id: 'step-2',
      position: 2,
      kind: 'informational',
      title: 'Второй шаг',
      description: 'Описание 2',
      ctaLabel: 'Далее',
      imageUrl: '/two.webp',
    },
    {
      id: 'step-3',
      position: 3,
      kind: 'informational',
      title: 'Финал',
      description: 'Описание 3',
      ctaLabel: 'Готово',
      imageUrl: '/three.webp',
    },
  ],
};

describe('OnboardingFlow', () => {
  beforeEach(() => {
    vi.mocked(recordStepView).mockReset().mockResolvedValue({ viewed: true });
    vi.mocked(completeOnboarding).mockReset();
  });

  it('uses the cinematic flow for beginner onboarding and completes all server evidence', async () => {
    const beginnerRequired: OnboardingRequired = {
      chain: 'beginner',
      versionId: 'beginner-v1',
      steps: [
        { ...required.steps[0]!, id: 'beginner-info' },
        {
          id: 'beginner-shot',
          position: 2,
          kind: 'tutorial_shot',
          title: 'Бросок',
          description: 'Бросай',
          ctaLabel: 'Дальше',
          tutorial: { shooterFrequency: 0.8, goalieFrequency: 0.65, goalFrequency: 0.55 },
        },
      ],
    };
    vi.mocked(completeOnboarding).mockResolvedValue({ required: null });
    const onCompleted = vi.fn();

    render(
      <OnboardingFlow
        runId="run-beginner"
        required={beginnerRequired}
        unlockGoalsRequired={475}
        onCompleted={onCompleted}
      />,
    );

    expect(screen.getByRole('region', { name: 'Кинематографичный онбординг' })).toBeInTheDocument();
    expect(screen.getByText('Порог: 475')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Закрыть серию' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Завершить историю' }));

    await waitFor(() => expect(recordStepView).toHaveBeenCalledWith('run-beginner', 'beginner-info'));
    await waitFor(() => expect(recordStepView).toHaveBeenCalledWith('run-beginner', 'beginner-shot'));
    await waitFor(() => expect(completeOnboarding).toHaveBeenCalledWith('run-beginner'));
    expect(onCompleted).toHaveBeenCalledWith({ required: null });
  });

  it('shows a retryable completion error inside the cinematic beginner flow', async () => {
    const beginnerRequired: OnboardingRequired = {
      chain: 'beginner',
      versionId: 'beginner-v1',
      steps: [{ ...required.steps[0]!, id: 'beginner-info' }],
    };
    vi.mocked(completeOnboarding)
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce({ required: null });
    const onCompleted = vi.fn();

    render(
      <OnboardingFlow
        runId="run-beginner"
        required={beginnerRequired}
        unlockGoalsRequired={300}
        onCompleted={onCompleted}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Завершить историю' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось завершить онбординг');
    expect(onCompleted).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Повторить историю' }));
    await waitFor(() => expect(onCompleted).toHaveBeenCalledWith({ required: null }));
  });

  it('shows semantic progress, navigation and records each reached step only once', async () => {
    render(<OnboardingFlow presentation="published" runId="run-1" required={required} onCompleted={vi.fn()} />);

    expect(screen.getByText('1 из 3')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Назад' })).not.toBeInTheDocument();
    await waitFor(() => expect(recordStepView).toHaveBeenCalledWith('run-1', 'step-1'));

    fireEvent.click(screen.getByRole('button', { name: 'Далее' }));
    expect(screen.getByText('2 из 3')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Назад' })).not.toBeInTheDocument();

    await waitFor(() => expect(recordStepView).toHaveBeenCalledTimes(2));
  });

  it('replaces a broken informational image with an accessible fallback', () => {
    render(<OnboardingFlow presentation="published" runId="run-1" required={required} onCompleted={vi.fn()} />);
    fireEvent.error(screen.getByRole('img', { name: 'Первый шаг' }));
    expect(
      screen.getByRole('img', { name: 'Изображение временно недоступно' }),
    ).toBeInTheDocument();
  });

  it('blocks completion until the server confirms it and exposes a retryable error', async () => {
    const pending = deferred<OnboardingRequiredResponse>();
    const onCompleted = vi.fn();
    vi.mocked(completeOnboarding)
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce({ required: null });
    render(
      <OnboardingFlow presentation="published"
        runId="run-1"
        required={{ ...required, steps: [required.steps[2]!] }}
        onCompleted={onCompleted}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Готово' }));
    expect(screen.getByRole('button', { name: 'Завершаем…' })).toBeDisabled();
    expect(onCompleted).not.toHaveBeenCalled();
    pending.reject(new Error('network'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось завершить онбординг');
    expect(onCompleted).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    await waitFor(() => expect(onCompleted).toHaveBeenCalledWith({ required: null }));
  });

  it('retries a transient final-step view failure before completing without duplicating success', async () => {
    const onCompleted = vi.fn();
    vi.mocked(recordStepView)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ viewed: true });
    vi.mocked(completeOnboarding).mockResolvedValue({ required: null });
    render(
      <OnboardingFlow presentation="published"
        runId="run-1"
        required={{ ...required, steps: [required.steps[2]!] }}
        onCompleted={onCompleted}
      />,
    );
    await waitFor(() => expect(recordStepView).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: 'Готово' }));

    await waitFor(() => expect(recordStepView).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(completeOnboarding).toHaveBeenCalledTimes(1));
    expect(onCompleted).toHaveBeenCalledWith({ required: null });

    fireEvent.click(screen.getByRole('button', { name: 'Готово' }));
    expect(recordStepView).toHaveBeenCalledTimes(2);
  });

  it('shares an in-flight view request and waits for it before completing', async () => {
    const pendingView = deferred<{ viewed: true }>();
    vi.mocked(recordStepView).mockReturnValue(pendingView.promise);
    vi.mocked(completeOnboarding).mockResolvedValue({ required: null });
    render(
      <OnboardingFlow presentation="published"
        runId="run-1"
        required={{ ...required, steps: [required.steps[2]!] }}
        onCompleted={vi.fn()}
      />,
    );
    await waitFor(() => expect(recordStepView).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: 'Готово' }));
    expect(recordStepView).toHaveBeenCalledTimes(1);
    expect(completeOnboarding).not.toHaveBeenCalled();

    pendingView.resolve({ viewed: true });
    await waitFor(() => expect(completeOnboarding).toHaveBeenCalledTimes(1));
    expect(recordStepView).toHaveBeenCalledTimes(1);
  });

  it('shares one active and successful view request across Strict Mode effect replay', async () => {
    const pendingView = deferred<{ viewed: true }>();
    vi.mocked(recordStepView).mockReturnValue(pendingView.promise);
    const view = render(
      <StrictMode>
        <OnboardingFlow presentation="published" runId="run-1" required={required} onCompleted={vi.fn()} />
      </StrictMode>,
    );
    await waitFor(() => expect(recordStepView).toHaveBeenCalledTimes(1));
    pendingView.resolve({ viewed: true });
    await pendingView.promise;

    view.rerender(
      <StrictMode>
        <OnboardingFlow presentation="published" runId="run-1" required={required} onCompleted={vi.fn()} />
      </StrictMode>,
    );
    expect(recordStepView).toHaveBeenCalledTimes(1);
  });

  it('bounds its scroll container to the viewport and contains overscroll', () => {
    expect(onboardingCss).toMatch(/\n\s*height:\s*var\(--app-viewport-height,\s*100dvh\)/);
    expect(onboardingCss).toMatch(/overscroll-behavior-y:\s*contain/);
    expect(onboardingCss).toMatch(/overflow-y:\s*auto/);
  });

  it('uses the same snow and shield before and after authentication', () => {
    render(<StartupSplash />);
    const initial = new DOMParser().parseFromString(staticStartupHtml, 'text/html');
    for (const root of [initial, document]) {
      const splash = root.querySelector('.snow-launch[role="status"]');
      const source = splash?.querySelector('img')?.getAttribute('src') ?? '';
      expect(source).toMatch(root === initial ? /^data:image\/webp;base64,/ : /^\/icons\/app-logo\.webp$/);
      expect(splash?.querySelector('.snow-launch__track')).toBeTruthy();
      expect(splash?.textContent?.trim()).toBe('');
    }
  });

  it('renders the launch screen without waiting for the application stylesheet', () => {
    expect(staticStartupHtml).not.toContain('href="/src/onboarding/launch.css"');
    expect(staticStartupHtml).toMatch(/<style[^>]*>[^<]*\.snow-launch/s);
    expect(staticStartupHtml).toMatch(/background:\s*radial-gradient/);
    expect(staticStartupHtml).toMatch(/\.snow-launch__shield/);
    expect(staticStartupHtml).toContain('name="hockey-startup-css" content="non-blocking"');
    expect(staticStartupHtml).not.toContain('startup-style.js');
  });

  it('splits a retryable startup error into sentences with space before the action', () => {
    render(
      <StartupSplash
        message="Не удалось подготовить игру. Проверьте соединение."
        retry={vi.fn()}
      />,
    );

    const alert = screen.getByRole('alert');
    expect(alert.querySelectorAll('.onboarding-flow__startup-message-line')).toHaveLength(2);
    expect(screen.getByText('Не удалось подготовить игру.')).toBeInTheDocument();
    expect(screen.getByText('Проверьте соединение.')).toBeInTheDocument();
    expect(onboardingCss).toMatch(
      /\.onboarding-flow__startup\s*\{[^}]*gap:\s*18px;[^}]*\}/s,
    );
  });

  it('keeps tutorial navigation forward-only', async () => {
    const tutorialRequired: OnboardingRequired = {
      chain: 'amateur',
      versionId: 'beginner-v1',
      steps: [
        required.steps[0]!,
        {
          id: 'tutorial',
          position: 2,
          kind: 'tutorial_shot',
          title: 'Первая шайба',
          description: 'Забей гол',
          ctaLabel: 'Далее',
          tutorial: { shooterFrequency: 0.2, goalieFrequency: 0.3, goalFrequency: 0.1 },
        },
        required.steps[2]!,
      ],
    };
    render(<OnboardingFlow presentation="published" runId="run-1" required={tutorialRequired} onCompleted={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }));
    await screen.findByTestId('tutorial-step');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm goal' }));
    expect(screen.queryByRole('button', { name: 'Tutorial Back' })).not.toBeInTheDocument();
  });

  it('does not decrement below zero when tutorial is the first published step', async () => {
    const tutorialOnly: OnboardingRequired = {
      chain: 'amateur',
      versionId: 'beginner-v2',
      steps: [
        {
          id: 'tutorial-first',
          position: 1,
          kind: 'tutorial_shot',
          title: 'Первая шайба',
          description: 'Забей гол',
          ctaLabel: 'Далее',
          tutorial: { shooterFrequency: 0.2, goalieFrequency: 0.3, goalFrequency: 0.1 },
        },
      ],
    };
    render(<OnboardingFlow presentation="published" runId="run-1" required={tutorialOnly} onCompleted={vi.fn()} />);

    expect(await screen.findByTestId('tutorial-step')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tutorial Back' })).not.toBeInTheDocument();
    expect(screen.getByText('1 из 1')).toBeInTheDocument();
  });

  it('finishes preview locally without public view or completion requests', async () => {
    const onCompleted = vi.fn();
    render(
      <OnboardingFlow presentation="published"
        mode="preview"
        runId="preview-pending"
        required={required}
        onCompleted={onCompleted}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }));
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }));
    fireEvent.click(screen.getByRole('button', { name: 'Готово' }));

    await waitFor(() => expect(onCompleted).toHaveBeenCalledWith({ required: null }));
    expect(recordStepView).not.toHaveBeenCalled();
    expect(completeOnboarding).not.toHaveBeenCalled();
  });
});
