// SMRE - Test básico
import 'package:flutter_test/flutter_test.dart';
import 'package:smre/main.dart';

void main() {
  testWidgets('App loads', (WidgetTester tester) async {
    await tester.pumpWidget(const SmreApp());
    expect(find.text('SMRE'), findsWidgets);
  });
}
