export const assert_exists = <T>(t?: T | null, msg?: string): T => {
  if (t === undefined || t === null) throw new Error(msg ?? 'doesn\'t exist!')
  return t
}

export type Res<S, F> = [true, S] | [false, F]
