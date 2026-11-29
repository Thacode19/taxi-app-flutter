import 'package:flutter_test/flutter_test.dart';
import 'package:taxi_passenger/app.dart';

void main() {
  test('MyApp kan worden aangemaakt', () {
    final app = MyApp();
    expect(app, isA<MyApp>());
  });
}
