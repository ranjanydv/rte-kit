import '@theranzanydv/rte-kit/styles.css';

export const metadata = { title: 'RTE Next fixture' };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
