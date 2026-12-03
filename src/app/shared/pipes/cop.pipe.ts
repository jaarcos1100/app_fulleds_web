import { Pipe, PipeTransform } from '@angular/core';

/** Formatea pesos colombianos: 15200 -> "$15.200" (symbol=false -> "15.200"). */
@Pipe({ name: 'cop', standalone: false })
export class CopPipe implements PipeTransform {
  transform(value: number | null | undefined, symbol = true): string {
    const text = Math.round(value ?? 0).toLocaleString('es-CO');
    return symbol ? '$' + text : text;
  }
}
