// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Keyboard as KeyboardComponent } from "./Keyboard";

interface RecordedAudio {
  src: string;
  volume: number;
  plays: number;
}

describe("Keyboard", () => {
  let Keyboard: typeof KeyboardComponent;
  let audios: Array<RecordedAudio>;

  beforeEach(async () => {
    audios = [];
    vi.stubGlobal(
      "Audio",
      class {
        readonly recorded: RecordedAudio;
        currentTime = 0;

        constructor(src: string) {
          this.recorded = { src, volume: 1, plays: 0 };
          audios.push(this.recorded);
        }

        set volume(value: number) {
          this.recorded.volume = value;
        }

        play() {
          this.recorded.plays += 1;

          return Promise.resolve();
        }

        pause() {}
      },
    );
    // soundPlayer unlocks audio once per page load, so every test gets a fresh module.
    vi.resetModules();
    const soundPlayer = await import("@/shared/services/browser/soundPlayer");
    soundPlayer.setSoundEnabled(true);
    ({ Keyboard } = await import("./Keyboard"));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** The silent play that soundPlayer runs on the first tap to satisfy autoplay rules. */
  function expectAudioUnlockedOnce(): void {
    expect(audios).toEqual([{ src: "/sounds/throw-sound.mp3", volume: 0, plays: 1 }]);
  }

  it("should send a doubled score and reset the toggle when double mode is active", () => {
    const onThrow = vi.fn();
    render(<Keyboard onThrow={onThrow} />);

    fireEvent.click(screen.getByRole("button", { name: "Double" }));
    fireEvent.click(screen.getByRole("button", { name: "20" }));

    expect(onThrow).toHaveBeenCalledWith("D20");
    expect(screen.getByRole("button", { name: "Double" }).getAttribute("aria-pressed")).toBe(
      "false",
    );
    expectAudioUnlockedOnce();
  });

  it("should switch to triple mode and disable unsupported targets when triple is toggled after double", () => {
    const onThrow = vi.fn();
    render(<Keyboard onThrow={onThrow} />);

    fireEvent.click(screen.getByRole("button", { name: "Double" }));
    fireEvent.click(screen.getByRole("button", { name: "Triple" }));

    expect(screen.getByRole("button", { name: "Double" }).getAttribute("aria-pressed")).toBe(
      "false",
    );
    expect(screen.getByRole("button", { name: "Triple" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(screen.getByRole("button", { name: "25" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "0" })).toHaveProperty("disabled", true);

    fireEvent.click(screen.getByRole("button", { name: "19" }));

    expect(onThrow).toHaveBeenCalledWith("T19");
  });

  it("should send a plain number when no multiplier is active", () => {
    const onThrow = vi.fn();
    render(<Keyboard onThrow={onThrow} />);

    fireEvent.click(screen.getByRole("button", { name: "18" }));

    expect(onThrow).toHaveBeenCalledWith(18);
    expectAudioUnlockedOnce();
  });

  it("should do nothing when the keyboard is disabled", () => {
    const onThrow = vi.fn();
    render(<Keyboard onThrow={onThrow} disabled />);

    fireEvent.click(screen.getByRole("button", { name: "Double" }));
    fireEvent.click(screen.getByRole("button", { name: "20" }));

    expect(onThrow).not.toHaveBeenCalled();
    expect(audios).toEqual([]);
  });
});
