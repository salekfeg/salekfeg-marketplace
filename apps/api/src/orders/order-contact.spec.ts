import { PHONE_REQUIRED_MESSAGE, orderContactFrom } from './order-contact.js';

const customer = { firstName: 'Cora', lastName: 'Customer', phone: '+44 7700 900123' as string | null };

describe('orderContactFrom', () => {
  it('builds the name and phone for the order', () => {
    expect(orderContactFrom(customer)).toEqual({
      ok: true,
      name: 'Cora Customer',
      phone: '+44 7700 900123',
    });
  });

  it('tidies spaces in the name and the phone', () => {
    expect(
      orderContactFrom({ firstName: '  Cora ', lastName: ' van   Customer ', phone: '  07700   900123 ' }),
    ).toEqual({ ok: true, name: 'Cora van Customer', phone: '07700 900123' });
  });

  it('refuses an account with no phone number', () => {
    expect(orderContactFrom({ ...customer, phone: null })).toEqual({
      ok: false,
      message: PHONE_REQUIRED_MESSAGE,
    });
  });

  it('refuses a blank phone number', () => {
    expect(orderContactFrom({ ...customer, phone: '   ' })).toEqual({
      ok: false,
      message: PHONE_REQUIRED_MESSAGE,
    });
  });

  it.each([['abc'], ['12'], ['+44 7700 900123 ext 5'], ['<script>']])(
    'refuses the phone number "%s"',
    (phone) => {
      expect(orderContactFrom({ ...customer, phone }).ok).toBe(false);
    },
  );

  it.each([['+44 7700 900123'], ['07700 900123'], ['(0161) 496 0000']])(
    'accepts the phone number "%s"',
    (phone) => {
      expect(orderContactFrom({ ...customer, phone }).ok).toBe(true);
    },
  );
});