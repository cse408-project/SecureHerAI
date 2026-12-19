/**
 * UI tests for the OTPInput component
 * Using React 19 compatible testing approach
 */
import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import OTPInput from '../../components/OTPInput';

jest.mock('react-native-otp-entry', () => ({
  OtpInput: ({ onTextChange, numberOfDigits }: { onTextChange: (value: string) => void; numberOfDigits: number }) => {
    const { TextInput } = jest.requireMock('react-native');
    return <TextInput testID="otp" onChangeText={onTextChange} maxLength={numberOfDigits} />;
  },
}));

describe('OTPInput UI Tests', () => {
  // Mock functions
  const mockOnTextChange = jest.fn();
  
  beforeEach(() => {
    jest.clearAllMocks();
  });
  
  test('accepts six digits by default and forwards input', async () => {
    const { getByTestId } = await render(<OTPInput onTextChange={mockOnTextChange} />);
    const input = getByTestId('otp');
    expect(input.props.maxLength).toBe(6);
    await fireEvent.changeText(input, '012345');
    expect(mockOnTextChange).toHaveBeenCalledWith('012345');
  });
  
  // Test rendering with label
  test('renders with label when provided', async () => {
    const { getByText } = await render(
      <OTPInput 
        onTextChange={mockOnTextChange}
        label="Enter OTP"
      />
    );
    
    expect(getByText('Enter OTP')).toBeTruthy();
  });
  
  // Test default help text
  test('renders help text with correct number of digits', async () => {
    const { getByText } = await render(
      <OTPInput 
        onTextChange={mockOnTextChange}
        numberOfDigits={4}
      />
    );
    
    expect(getByText('Enter the 4-digit code sent to your email')).toBeTruthy();
  });
  
  // Test different number of digits
  test('displays correct help text for different number of digits', async () => {
    const { getByText, unmount } = await render(
      <OTPInput 
        onTextChange={mockOnTextChange}
        numberOfDigits={6}
      />
    );
    
    expect(getByText('Enter the 6-digit code sent to your email')).toBeTruthy();
    await unmount();
    
    const { getByText: getByText2 } = await render(
      <OTPInput 
        onTextChange={mockOnTextChange}
        numberOfDigits={8}
      />
    );
    
    expect(getByText2('Enter the 8-digit code sent to your email')).toBeTruthy();
  });
});
