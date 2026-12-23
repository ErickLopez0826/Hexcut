/**
 * Reloj del video: "mm:ss.d", o "h:mm:ss.d" a partir de una hora. Después del punto van décimas
 * de segundo. No se muestran fotogramas: con 30 por segundo parecían segundos que saltaban a 30.
 */
export function formatClock(seconds: number): string {
  // Se recorta hacia abajo: un segundo no aparece antes de haber llegado.
  const tenths = Math.floor(Math.max(0, seconds) * 10 + 1e-6)
  const total = Math.floor(tenths / 10)
  const two = (n: number) => String(n).padStart(2, '0')
  const hours = Math.floor(total / 3600)
  const clock = `${two(Math.floor(total / 60) % 60)}:${two(total % 60)}.${tenths % 10}`
  return hours ? `${hours}:${clock}` : clock
}
