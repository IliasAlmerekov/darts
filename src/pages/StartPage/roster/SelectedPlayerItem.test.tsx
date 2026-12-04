// @vitest-environment jsdom

import { createEvent, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DndContext, useSensor, useSensors, type SensorProps } from "@dnd-kit/core";
import { SortableContext } from "@dnd-kit/sortable";
import { buildUserProps } from "@/shared/types/player.test-support";
import SelectedPlayerItem from "./SelectedPlayerItem";

const onPointerDown = vi.fn();
const onContextMenu = vi.fn();

class TestSensor {
  autoScrollEnabled = false;

  constructor(_props: SensorProps<object>) {}

  static activators = [
    { eventName: "onPointerDown" as const, handler: onPointerDown },
    { eventName: "onContextMenu" as const, handler: onContextMenu },
  ];
}

function renderItem(): void {
  function Context(): React.JSX.Element {
    const sensors = useSensors(useSensor(TestSensor));

    return (
      <DndContext sensors={sensors}>
        <SortableContext items={[1]}>
          <SelectedPlayerItem
            name="Alice"
            user={buildUserProps({ id: 1, name: "Alice" })}
            handleClick={() => {}}
            dragEnd={false}
          />
        </SortableContext>
      </DndContext>
    );
  }

  onPointerDown.mockReset();
  onContextMenu.mockReset();
  render(<Context />);
}

describe("SelectedPlayerItem", () => {
  it("wires the move button as the sortable activator", () => {
    renderItem();

    const moveButton = screen.getByRole("button", { name: "Move player" });

    expect(moveButton.getAttribute("type")).toBe("button");
    expect(moveButton.getAttribute("aria-roledescription")).toBe("sortable");
    fireEvent.pointerDown(moveButton);
    const active = onPointerDown.mock.calls[0]?.[2].active;
    expect(active.activatorNode.current).toBe(moveButton);
    expect(active.node.current).toBe(moveButton.parentElement?.parentElement);
  });

  it("stops the move icon from being dragged as a native image", () => {
    renderItem();

    const moveIcon = screen.getByRole("img", { name: "Move icon" });

    expect(moveIcon.getAttribute("draggable")).toBe("false");
  });

  it("stops the delete icon from being dragged as a native image", () => {
    renderItem();

    const deleteIcon = screen.getByRole("img", { name: "Delete" });

    expect(deleteIcon.getAttribute("draggable")).toBe("false");
  });

  it("cancels the context menu on the move button", () => {
    renderItem();

    const moveButton = screen.getByRole("button", { name: "Move player" });
    const notCancelled = fireEvent.contextMenu(moveButton);

    expect(notCancelled).toBe(false);
  });

  it("keeps the sortable listeners when it cancels the context menu", () => {
    renderItem();

    const moveButton = screen.getByRole("button", { name: "Move player" });
    fireEvent.pointerDown(moveButton);
    expect(onPointerDown).toHaveBeenCalledTimes(1);
    const event = createEvent.contextMenu(moveButton);
    const descriptor = Object.getOwnPropertyDescriptor(Event.prototype, "defaultPrevented");
    const checkedStates: Array<boolean> = [];

    Object.defineProperty(event, "defaultPrevented", {
      get() {
        const prevented = descriptor?.get?.call(event) === true;
        checkedStates.push(prevented);

        return prevented;
      },
    });

    expect(fireEvent(moveButton, event)).toBe(false);
    expect(checkedStates).toContain(true);
    expect(onContextMenu).not.toHaveBeenCalled();
  });
});
