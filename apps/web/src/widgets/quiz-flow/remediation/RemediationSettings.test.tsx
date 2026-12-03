import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ConfirmBar } from '@/shared/ui/ConfirmedSettings'
import { RemediationOptionFields, useRemediationOptions } from './RemediationSettings'
import { emptyRemediationDoc } from './remediationModel'

afterEach(cleanup)

function Harness({ commit }: { commit: (patch: object) => void }) {
  const options = useRemediationOptions(emptyRemediationDoc(), commit)
  return (
    <>
      <RemediationOptionFields keys={['batch', 'placement']} draft={options.draft} edit={options.edit} />
      <ConfirmBar dirty={options.dirty} onApply={options.apply} onReset={options.reset} />
    </>
  )
}

describe('补漏选项（放在各出题方式自己的弹窗里）', () => {
  it('只显示该方式需要的几项', () => {
    render(<Harness commit={vi.fn()} />)
    expect(screen.getByText('分批补漏')).toBeTruthy()
    expect(screen.getByText('新题放哪')).toBeTruthy()
    expect(screen.queryByText('什么时候出')).toBeNull()
    expect(screen.queryByText('出题方式')).toBeNull()
  })

  it('选了不生效，点「确定应用」才一次性生效，分批一变从第 1 批重来', () => {
    const commit = vi.fn()
    render(<Harness commit={commit} />)
    fireEvent.click(screen.getByText('每批几道'))
    fireEvent.click(screen.getByText('集中在补漏页'))
    expect(commit).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('确定应用'))
    expect(commit).toHaveBeenCalledTimes(1)
    expect(commit).toHaveBeenCalledWith(expect.objectContaining({ placement: 'block', batch_mode: 'count', batch_roots: [], batch_number: 1 }))
  })
})
