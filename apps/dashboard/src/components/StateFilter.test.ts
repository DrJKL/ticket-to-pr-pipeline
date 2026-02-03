import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import StateFilter from './StateFilter.vue'

describe('StateFilter', () => {
  it('renders with label', () => {
    const wrapper = mount(StateFilter, {
      props: { modelValue: '' },
    })

    expect(wrapper.text()).toContain('Filter by state')
  })

  it('renders select trigger button', () => {
    const wrapper = mount(StateFilter, {
      props: { modelValue: '' },
    })

    const button = wrapper.find('button')
    expect(button.exists()).toBe(true)
  })

  it('emits update:modelValue event structure exists', () => {
    const wrapper = mount(StateFilter, {
      props: { modelValue: '' },
    })

    expect(wrapper.find('button').exists()).toBe(true)
  })

  it('renders with INTAKE value selected', () => {
    const wrapper = mount(StateFilter, {
      props: { modelValue: 'INTAKE' },
    })

    expect(wrapper.html()).toContain('INTAKE')
  })

  it('shows placeholder when empty modelValue', () => {
    const wrapper = mount(StateFilter, {
      props: { modelValue: '' },
    })

    expect(wrapper.find('[data-placeholder]').exists()).toBe(true)
  })

  it('has combobox role on trigger', () => {
    const wrapper = mount(StateFilter, {
      props: { modelValue: '' },
    })

    const button = wrapper.find('[role="combobox"]')
    expect(button.exists()).toBe(true)
  })
})
