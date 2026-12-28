import { KeyboardSensor, MouseSensor, TouchSensor, useSensor, useSensors } from '@dnd-kit/core'
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable'

/** No mouse só a alça arrasta (não atrapalha selecionar texto). */
class HandleMouseSensor extends MouseSensor {
  static override activators = [
    {
      eventName: 'onMouseDown' as const,
      handler: ({ nativeEvent }: { nativeEvent: MouseEvent }) =>
        (nativeEvent.target as HTMLElement | null)?.closest('[data-drag-handle]') != null,
    },
  ]
}

/** Mesma lógica de arrastar nas listas e nas etiquetas. */
export function useDragSensors() {
  return useSensors(
    useSensor(HandleMouseSensor, { activationConstraint: { distance: 6 } }),
    // Toque: segurar por um instante antes de arrastar (rolagem livre).
    useSensor(TouchSensor, { activationConstraint: { delay: 300, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
}
