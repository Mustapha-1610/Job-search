import {
  QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
  type UseQueryOptions
} from '@tanstack/react-query'
import type { IpcChannel, IpcRequest, IpcResponse } from '@shared/ipc'

/** Calls the main process; throws the error message on failure. */
export async function call<C extends IpcChannel>(
  channel: C,
  ...args: IpcRequest<C> extends undefined ? [] : [IpcRequest<C>]
): Promise<IpcResponse<C>> {
  const res = await window.api.invoke(channel, ...args)
  if (!res.ok) throw new Error(res.error)
  return res.data as IpcResponse<C>
}

export const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false, staleTime: 5_000, retry: false } }
})

export function useIpc<C extends IpcChannel>(
  channel: C,
  arg?: IpcRequest<C>,
  opts?: Partial<UseQueryOptions<IpcResponse<C>>>
) {
  return useQuery<IpcResponse<C>>({
    queryKey: [channel, arg ?? null],
    queryFn: () => (call as (c: C, a?: unknown) => Promise<IpcResponse<C>>)(channel, arg),
    ...opts
  })
}

/** Mutation that invalidates the given query channels on success. */
export function useIpcMutation<C extends IpcChannel>(channel: C, invalidate: IpcChannel[] = []) {
  const qc = useQueryClient()
  return useMutation<IpcResponse<C>, Error, IpcRequest<C>>({
    mutationFn: (arg) => (call as (c: C, a?: unknown) => Promise<IpcResponse<C>>)(channel, arg),
    onSuccess: () => {
      for (const ch of invalidate) void qc.invalidateQueries({ queryKey: [ch] })
    }
  })
}
