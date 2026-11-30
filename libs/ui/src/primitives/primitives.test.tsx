import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  DescriptionList,
  EmptyState,
  Input,
  LoadingState,
  RadioGroup,
  Select,
  TextArea,
  Tooltip,
  cn,
  initials,
} from '../index';

describe('cn', () => {
  it('lets the caller override', () =>
    expect(cn('p-2 text-ink', false, 'p-4')).toBe('text-ink p-4'));
});

describe('Button', () => {
  it('defaults to a plain button and handles clicks', async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Save</Button>);
    const b = screen.getByRole('button', { name: 'Save' });
    expect(b).toHaveAttribute('type', 'button');
    await userEvent.click(b);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('blocks clicks while loading and says it is busy', async () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick} className="extra">
        Save
      </Button>,
    );
    const b = screen.getByRole('button', { name: 'Save' });
    await userEvent.click(b);
    expect(onClick).not.toHaveBeenCalled();
    expect(b).toHaveAttribute('aria-busy', 'true');
    expect(b).toHaveClass('extra');
  });
});

describe('fields', () => {
  it('ties label, hint and error to the control', () => {
    const { rerender } = render(<Input label="Email" hint="We never share it" />);
    const input = screen.getByRole('textbox', { name: 'Email' });
    expect(input).toHaveAccessibleDescription('We never share it');
    rerender(<Input label="Email" hint="We never share it" error="Enter an email" />);
    expect(input).toHaveAccessibleDescription('Enter an email');
    expect(input).toBeInvalid();
    expect(screen.getByText('Enter an email').closest('[aria-live]')).toHaveAttribute(
      'aria-live',
      'polite',
    );
  });

  it('marks the optional ones', () => {
    render(<TextArea label="Notes" optional />);
    expect(screen.getByRole('textbox', { name: 'Notes (optional)' })).toBeInTheDocument();
  });

  it('keeps a hidden label available to screen readers', () => {
    render(<Input label="Search" hideLabel id="s" />);
    expect(screen.getByLabelText('Search')).toHaveAttribute('id', 's');
  });

  it('selects an option', async () => {
    const onChange = vi.fn();
    render(
      <Select
        label="Vet"
        placeholder="Choose"
        options={[{ value: 'a', label: 'Dr A' }]}
        onChange={onChange}
        defaultValue=""
      />,
    );
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Vet' }), 'a');
    expect(onChange).toHaveBeenCalledOnce();
  });

  it('toggles checkboxes and radio groups by label', async () => {
    const onChange = vi.fn();
    render(
      <>
        <Checkbox label="Desexed" hint="If known" />
        <RadioGroup
          legend="Channel"
          name="c"
          value="a"
          onChange={onChange}
          options={[
            { value: 'a', label: 'A' },
            { value: 'b', label: 'B', hint: 'x' },
          ]}
        />
      </>,
    );
    const box = screen.getByRole('checkbox', { name: 'Desexed' });
    await userEvent.click(screen.getByText('Desexed'));
    expect(box).toBeChecked();
    expect(box).toHaveAccessibleDescription('If known');
    expect(screen.getByRole('group', { name: 'Channel' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: 'B' }));
    expect(onChange).toHaveBeenCalledWith('b');
  });
});

describe('display', () => {
  it('builds initials without the title', () => {
    expect([initials('Dr James Whitlock'), initials('Cher'), initials('')]).toEqual([
      'JW',
      'C',
      '',
    ]);
  });

  it('falls back to initials when a photo fails', () => {
    const { container } = render(
      <Avatar name="Biscuit Marsh" src="https://x/y.jpg" label="Biscuit" />,
    );
    fireEvent.error(container.querySelector('img')!);
    expect(screen.getByRole('img', { name: 'Biscuit' })).toHaveTextContent('BM');
  });

  it('shows tooltips on focus and hides them on Escape', async () => {
    render(
      <Tooltip text="More detail">
        <button>Info</button>
      </Tooltip>,
    );
    await userEvent.tab();
    expect(screen.getByRole('tooltip')).toHaveTextContent('More detail');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('tooltip')).toBeNull();
    await userEvent.hover(screen.getByRole('button'));
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    await userEvent.unhover(screen.getByRole('button'));
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('announces problems assertively and news politely', () => {
    render(
      <>
        <Alert tone="bad" title="Failed">
          Try again
        </Alert>
        <Alert action={<button>Undo</button>}>Saved</Alert>
      </>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Failed');
    expect(screen.getByRole('status')).toHaveTextContent('Saved');
  });

  it('renders the small pieces', () => {
    render(
      <Card as="section">
        <Badge tone="good">Paid</Badge>
        <EmptyState title="No pets" icon="i" action={<button>Add</button>}>
          Add one
        </EmptyState>
        <DescriptionList items={[{ term: 'Breed', value: 'Collie' }]} />
        <LoadingState label="Loading pets" rows={1} />
      </Card>,
    );
    expect(screen.getByText('Paid')).toBeInTheDocument();
    expect(screen.getByText('Collie')).toBeInTheDocument();
    expect(screen.getByText('Loading pets')).toBeInTheDocument();
    act(() => undefined);
  });
});
