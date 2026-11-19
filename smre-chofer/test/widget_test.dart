import 'package:flutter_test/flutter_test.dart';

import 'package:smre_chofer/main.dart';

void main() {
  testWidgets('La app del chofer arranca y muestra el título SMRE',
      (WidgetTester tester) async {
    await tester.pumpWidget(const SmreChoferApp());
    await tester.pump();

    expect(find.text('SMRE · Chofer'), findsOneWidget);
  });
}
